// durable/escalation.ts — 人机协作升级模块(v5 吸收点 16:Escalation 双触发不中断)。
// 三段式语义的机制层映射(AutoManus v5 实测原文:"When triggered, the AI notifies
// your team and tells the customer a specialist will follow up, while continuing
// the conversation."):
//   1. 通知团队 → trigger() 落盘 + onEvent('escalation.triggered') → 宿主桥接团队
//      通知(cli-app 经 dataBus topic 'escalation' → SSE 直达 renderer);
//   2. 告知客户专家会跟进 → 事件携带 channel/peer/note,宿主决定经 message-gateway
//      send 或 draft-gate 投递 —— 底座不外发(外发红线:发送仅宿主/UI);
//   3. 继续对话不中断 → trigger() 同步立即返回、不终止会话;模型工具 escalate
//      返回确认文本后 AI 继续服务,底座无任何打断/停机路径。
// 双触发(AutoManus 双 checkbox:客户要求人工/问题超出知识库):触发条件是插件业务
// 语义,底座只收 trigger 标识 —— 每次触发独立成条,双通道可各自/同时触发,互不合并。
// 人工红线(对齐 draft-gate):resolve 仅 service API(宿主/UI),不作模型工具;
// escalate 开放为模型工具 —— 升级 = 向人类交接,降低 AI 自主性,方向安全。
// 持久化:escalations.jsonl append-only(escalation.triggered/resolved),重启回读
// 重建,半行跳过不阻断启动(对齐 task-queue/draft-gate 容错)。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export type EscalationStatus = 'open' | 'resolved'

export interface EscalationItem {
  id: string
  /** 触发标识(插件定义,如 'human-requested'/'out-of-knowledge-base';底座不解释) */
  trigger: string
  /** 客户所在渠道(可选;供宿主回通知定位会话) */
  channel?: string
  /** 渠道内对端标识(可选) */
  peer?: string
  /** 触发说明(如客户诉求摘要;插件注入) */
  note?: string
  /** 不透明上下文(插件注入,底座不解释) */
  context?: Record<string, string>
  status: EscalationStatus
  /** 触发时刻(毫秒时间戳) */
  createdAt: number
  /** 解决时刻(resolve 时写入) */
  resolvedAt?: number
  /** 解决人(resolve 时写入) */
  resolvedBy?: string
}

export type EscalationEvent =
  | { time: number; kind: 'escalation.triggered'; item: EscalationItem }
  | { time: number; kind: 'escalation.resolved'; item: EscalationItem }

export interface EscalationOptions {
  stateDir: string
  /** 事件回调(异常不阻断主流程,只记账;团队通知桥接位) */
  onEvent?: (event: EscalationEvent) => void
}

export interface Escalation {
  /** 触发升级:创建 open 记录 + 落盘 + 事件;同步立即返回(不中断语义) */
  trigger(input: { trigger: string; channel?: string; peer?: string; note?: string; context?: Record<string, string> }): EscalationItem
  /** 解决(仅 open):open → resolved(终态) —— 人工决策,仅宿主/UI 调用,不作模型工具 */
  resolve(id: string, by: string): EscalationItem
  list(filter?: { status?: EscalationStatus }): EscalationItem[]
  get(id: string): EscalationItem | undefined
  /** 模型工具(escalate;resolve 不在此 —— 人工红线) */
  readonly extension: Extension
}

export function createEscalation(opts: EscalationOptions): Escalation {
  const file = join(opts.stateDir, 'escalations.jsonl').replaceAll('\\', '/')
  const items = new Map<string, EscalationItem>()
  let seq = 0

  mkdirSync(dirname(file), { recursive: true })

  function emit(event: EscalationEvent): void {
    try {
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断状态机(与内存态一致优先)
    }
    try {
      opts.onEvent?.(event)
    } catch {
      // 回调失败不阻断主流程(fail open;对齐 draft-gate)
    }
  }

  function requireItem(id: string): EscalationItem {
    const item = items.get(id)
    if (!item) throw new Error(`升级记录不存在:${id}`)
    return item
  }

  // 重启回读:逐行重建内存状态;半行/坏行跳过;序号从已见 id 恢复
  if (existsSync(file)) {
    try {
      const lines = readFileSync(file, 'utf8').split('\n')
      for (const line of lines) {
        if (line.trim().length === 0) continue
        try {
          const event = JSON.parse(line) as EscalationEvent
          if (!event?.item?.id) continue
          items.set(event.item.id, event.item)
          const n = Number(event.item.id.slice(4))
          if (Number.isInteger(n) && n > seq) seq = n
        } catch {
          // 半行(并发写入)跳过
        }
      }
    } catch {
      // 整文件读失败按空状态启动(不阻断)
    }
  }

  function trigger(input: { trigger: string; channel?: string; peer?: string; note?: string; context?: Record<string, string> }): EscalationItem {
    seq++
    const item: EscalationItem = {
      id: `esc-${seq}`,
      trigger: input.trigger,
      channel: input.channel,
      peer: input.peer,
      note: input.note,
      context: input.context,
      status: 'open',
      createdAt: Date.now(),
    }
    items.set(item.id, item)
    emit({ time: Date.now(), kind: 'escalation.triggered', item })
    return item
  }

  function resolve(id: string, by: string): EscalationItem {
    const item = requireItem(id)
    if (item.status !== 'open') throw new Error(`仅 open 可解决,当前 ${item.status}:${id}`)
    item.status = 'resolved'
    item.resolvedAt = Date.now()
    item.resolvedBy = by
    emit({ time: Date.now(), kind: 'escalation.resolved', item })
    return item
  }

  function list(filter?: { status?: EscalationStatus }): EscalationItem[] {
    const all = [...items.values()]
    return filter?.status ? all.filter((i) => i.status === filter.status) : all
  }

  // 模型工具:escalate(升级=向人类交接,方向安全,开放给模型);
  // resolve 不在此 —— 人工决策红线(仅宿主/UI 经 service API 调用)。
  const escalateTool = defineTool({
    name: 'escalate',
    description: '触发人机协作升级:通知团队跟进当前会话;触发后请继续对话不中断,专家将跟进接手',
    parameters: Type.Object({
      trigger: Type.String({ description: '触发标识(如 human-requested/out-of-knowledge-base)' }),
      note: Type.Optional(Type.String({ description: '触发说明(客户诉求摘要等)' })),
      channel: Type.Optional(Type.String({ description: '客户所在渠道' })),
      peer: Type.Optional(Type.String({ description: '渠道内对端标识' })),
    }),
    async execute(args) {
      const item = trigger(args)
      return {
        output: [{
          type: 'text',
          text: `已触发升级 ${item.id}(trigger=${item.trigger});团队已收到通知,请继续与客户对话,专家将跟进接手。`,
        }],
      }
    },
  })

  const extension = defineExtension({
    name: 'escalation',
    tools: [escalateTool],
  })

  return {
    trigger,
    resolve,
    list,
    get: (id: string) => items.get(id),
    extension,
  }
}
