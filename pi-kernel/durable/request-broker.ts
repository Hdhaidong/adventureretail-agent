// durable/request-broker.ts — 请求闸门 + 无人值守开关(P2:抑制 ask_user 打断)。
// 实证依据(REA on OpenWorker,运行时数据 + persona 硬规则):
//   - worker 层硬规则「never use ask_user」:长任务不向用户提问,避免反复打断;
//   - 运行数据 <coworker>/unattended.json = {"a14751c4-c4":true,"ddf2ba2c-558":true} ——
//     按会话 ID 的布尔映射:开启 = 该会话进入无人值守,助手不再提问,改为记录并继续。
//   - 用户痛点确认:「不要一直输入」= ask_user 打断过多,需抑制。
// 设计决策:
//   - 三类请求闸门:question(提问)/plan(计划确认)/directory(目录授权);
//     状态机 pending → approved | denied | auto(terminal);
//     auto = 无人值守会话下自动降级(记录原因,不阻塞) —— 对应 openworker 的「不打断」。
//   - unattended(sessionId) 开关落 unattended.json,格式与 OpenWorker 一致({"<id>":true}),
//     落盘/回读范式对齐 message-gateway 的水位线持久化:mkdirSync + writeFileSync(缩进 JSON);
//     读失败/坏文件按「全关」启动(默认不打断抑制,安全优先)。
//   - 底座零业务红线:请求类型语义由插件/宿主解释,底座只提供闸门机制与开关;
//     与 PK-1 审批闸门分工 —— draft-gate 管「对外消息」,本模块管「对用户的问询中断」。
//   - 不阻塞保证:unattended=true 时 request() 立即返回 auto,绝不等待人工。
//   - 开关写操作仅宿主/UI 开放(与审批闸门同向红线):不作为模型工具,AI 不得自行关闭打断。

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export type RequestKind = 'question' | 'plan' | 'directory'
export type RequestStatus = 'pending' | 'approved' | 'denied' | 'auto'

export interface BrokerRequest {
  id: string
  /** 会话标识(无人值守开关按此粒度) */
  sessionId: string
  kind: RequestKind
  prompt: string
  status: RequestStatus
  createdAt: number
  resolvedAt?: number
  resolvedBy?: string
  /** auto 降级原因(无人值守自动放行) */
  autoReason?: string
}

export interface RequestBrokerOptions {
  stateDir: string
  /** 事件回调(每次落盘后触发;SSE 桥接用),抛错不影响主流程 */
  onEvent?: (event: RequestBrokerEvent) => void
}

export type RequestBrokerEvent =
  | { time: number; kind: 'request.created'; request: BrokerRequest }
  | { time: number; kind: 'request.resolved'; request: BrokerRequest }
  | { time: number; kind: 'request.unattended'; sessionId: string; value: boolean }

export interface RequestBroker {
  /** 发起请求:无人值守会话立即降级 auto(不阻塞);否则入队 pending 等人工 */
  request(input: { sessionId?: string; kind: RequestKind; prompt: string }): BrokerRequest
  list(filter?: { status?: RequestStatus; sessionId?: string }): BrokerRequest[]
  get(id: string): BrokerRequest | undefined
  /** 人工决策(仅 pending):pending → approved|denied;已终态不可再动 */
  resolve(id: string, decision: 'approved' | 'denied', by: string): BrokerRequest
  /** 无人值守开关(读) */
  unattended(sessionId: string): boolean
  /** 无人值守开关(写;仅宿主/UI 调用,不作模型工具)+ 落盘 */
  setUnattended(sessionId: string, value: boolean): void
  /** 已开启无人值守的会话清单 */
  unattendedSessions(): string[]
  /** 模型工具集(request_ask / request_list);开关写不在此(宿主红线) */
  readonly extension: Extension
}

const KIND_LABEL: Record<RequestKind, string> = {
  question: '提问',
  plan: '计划确认',
  directory: '目录授权',
}

const DEFAULT_SESSION = 'default'

export function createRequestBroker(opts: RequestBrokerOptions): RequestBroker {
  const file = join(opts.stateDir, 'requests.jsonl').replaceAll('\\', '/')
  const unattendedFile = join(opts.stateDir, 'unattended.json').replaceAll('\\', '/')

  const requests = new Map<string, BrokerRequest>()
  const unattendedMap = new Map<string, boolean>()
  let seq = 0

  function append(event: RequestBrokerEvent): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存状态(对齐 draft-gate 容错)
    }
  }

  function emit(event: RequestBrokerEvent): void {
    append(event)
    try {
      opts.onEvent?.(event)
    } catch {
      // SSE 桥接失败不阻断主流程(fail open)
    }
  }

  function persistUnattended(): void {
    try {
      mkdirSync(dirname(unattendedFile), { recursive: true })
      const obj: Record<string, boolean> = {}
      for (const [sessionId, value] of unattendedMap) if (value) obj[sessionId] = true
      writeFileSync(unattendedFile, `${JSON.stringify(obj, null, 2)}\n`, 'utf8')
    } catch {
      // 开关落盘失败不阻断内存状态
    }
  }

  // 重启回读:请求逐行重建(created/resolved 覆盖同一 id);序号从已见 id 恢复
  if (existsSync(file)) {
    try {
      const lines = readFileSync(file, 'utf8').split('\n')
      for (const line of lines) {
        if (line.trim().length === 0) continue
        try {
          const event = JSON.parse(line) as RequestBrokerEvent
          if (event?.kind === 'request.created' || event?.kind === 'request.resolved') {
            const request = event.request
            if (!request?.id) continue
            requests.set(request.id, request)
            const n = Number(request.id.slice(2))
            if (Number.isInteger(n) && n > seq) seq = n
          }
        } catch {
          // 半行(并发写入)跳过
        }
      }
    } catch {
      // 整文件读失败按空队列启动(不阻断)
    }
  }

  // 重启回读:无人值守开关(仅认 boolean true;其余忽略)
  if (existsSync(unattendedFile)) {
    try {
      const raw = JSON.parse(readFileSync(unattendedFile, 'utf8')) as Record<string, unknown>
      for (const [sessionId, value] of Object.entries(raw ?? {})) {
        if (value === true) unattendedMap.set(sessionId, true)
      }
    } catch {
      // 坏文件按全关启动(安全优先)
    }
  }

  function request(input: { sessionId?: string; kind: RequestKind; prompt: string }): BrokerRequest {
    const sessionId = input.sessionId ?? DEFAULT_SESSION
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
    if (prompt.length === 0) throw new Error('请求内容不能为空(prompt)')
    if (!(input.kind in KIND_LABEL)) throw new Error(`请求类型非法:${String(input.kind)}(仅 question/plan/directory)`)
    seq++
    const auto = unattendedMap.get(sessionId) === true
    const created: BrokerRequest = {
      id: `r-${seq}`,
      sessionId,
      kind: input.kind,
      prompt,
      status: auto ? 'auto' : 'pending',
      createdAt: Date.now(),
      ...(auto ? { resolvedAt: Date.now(), autoReason: 'unattended(无人值守会话,记录并继续)' } : {}),
    }
    requests.set(created.id, created)
    emit({ time: created.createdAt, kind: 'request.created', request: created })
    return created
  }

  function list(filter?: { status?: RequestStatus; sessionId?: string }): BrokerRequest[] {
    let all = [...requests.values()]
    if (filter?.status) all = all.filter((r) => r.status === filter.status)
    if (filter?.sessionId) all = all.filter((r) => r.sessionId === filter.sessionId)
    return all
  }

  function resolve(id: string, decision: 'approved' | 'denied', by: string): BrokerRequest {
    const existing = requests.get(id)
    if (!existing) throw new Error(`请求不存在:${id}`)
    if (existing.status !== 'pending') throw new Error(`仅 pending 可决议,当前 ${existing.status}:${id}`)
    existing.status = decision
    existing.resolvedAt = Date.now()
    existing.resolvedBy = by
    requests.set(id, existing)
    emit({ time: existing.resolvedAt, kind: 'request.resolved', request: existing })
    return existing
  }

  function unattended(sessionId: string): boolean {
    return unattendedMap.get(sessionId) === true
  }

  function setUnattended(sessionId: string, value: boolean): void {
    if (value) unattendedMap.set(sessionId, true)
    else unattendedMap.delete(sessionId)
    persistUnattended()
    emit({ time: Date.now(), kind: 'request.unattended', sessionId, value })
  }

  function unattendedSessions(): string[] {
    return [...unattendedMap.entries()].filter(([, value]) => value).map(([sessionId]) => sessionId)
  }

  // -------------------------------------------------------------------------
  // 模型工具(P2):request_ask 为 ask_user 的抑制替代 —— 无人值守下不阻塞
  // -------------------------------------------------------------------------

  const requestAskTool = defineTool({
    name: 'request_ask',
    description:
      '向用户发起一次请求(提问/计划确认/目录授权)。无人值守会话下自动降级为「记录并继续」,' +
      '不阻塞执行;普通会话下入队待人工回应。避免反复打断用户时优先使用本工具。',
    parameters: Type.Object({
      kind: Type.String({ description: 'question(提问)/plan(计划确认)/directory(目录授权)' }),
      prompt: Type.String({ description: '请求内容(非空)' }),
      sessionId: Type.Optional(Type.String({ description: '会话标识(省略 = default)' })),
    }),
    async execute(args) {
      try {
        const item = request({
          ...(args.sessionId !== undefined ? { sessionId: args.sessionId } : {}),
          kind: args.kind as RequestKind,
          prompt: args.prompt,
        })
        const label = KIND_LABEL[item.kind]
        return {
          output: [
            {
              type: 'text',
              text:
                item.status === 'auto'
                  ? `${label} #${item.id}:无人值守会话,已记录并继续(${item.autoReason})`
                  : `${label} #${item.id}:已入队待人工回应(pending)`,
            },
          ],
        }
      } catch (error) {
        return {
          output: [{ type: 'text', text: `请求失败:${error instanceof Error ? error.message : String(error)}` }],
        }
      }
    },
  })

  const requestListTool = defineTool({
    name: 'request_list',
    description: '查看请求队列(含无人值守自动降级记录)。',
    parameters: Type.Object({}),
    async execute() {
      const all = list()
      if (all.length === 0) return { output: [{ type: 'text', text: '请求队列为空' }] }
      const text = all
        .map((r) => `${r.status === 'pending' ? '[?]' : r.status === 'auto' ? '[~]' : '[x]'} ${r.id} ${KIND_LABEL[r.kind]} · ${r.prompt}`)
        .join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({
    name: 'request-broker',
    tools: [requestAskTool, requestListTool],
  })

  return {
    request,
    list,
    get: (id) => requests.get(id),
    resolve,
    unattended,
    setUnattended,
    unattendedSessions,
    extension,
  }
}
