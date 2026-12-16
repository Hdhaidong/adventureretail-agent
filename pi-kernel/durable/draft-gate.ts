// durable/draft-gate.ts — 待审草稿闸门(PK-1 审批闸门 M1:队列模型+状态机+持久化)。
// 设计决策(源自 AutoManus 调研闭环「AI 生成对外消息必先生成待审草稿,人工确认后投递」+ PK-1 规格):
//   - 事件流 append-only 落 drafts.jsonl(draft.created/draft.updated),重启回读重建状态;
//     半行(并发写入)跳过不阻断启动(对齐 task-queue/DataBus 容错模式)。
//   - 状态机: pending →approve→ approved →deliver→ sent;pending →reject→ rejected;
//     pending →edit→ pending(修正正文后重审);pending →TTL→ expired(ttlMs 默认 0 禁用)。
//   - 五条不变量: ①sent 只能从 approved 迁入(未获批准拒绝投递);
//     ②只有 pending 可 approve/reject/edit(终态不可再动);
//     ③deliver 幂等(已 sent 直接返回,不重复投递);
//     ④投递器抛错保持 approved(可重试,错误上抛供调用方记账);
//     ⑤TTL 默认 0(不自动过期,过期需显式启用)。
//   - 底座零业务红线: kind/templateId/渠道/触发规则/模板库全部由插件注入,底座只提供机制;
//     renderTemplate 仅做 {{var}} 字面替换——回调式单遍(替换值不再被扫描,防二次解析),
//     变量缺失降级空串。投递器(outbox 唯一入口)与决策回调(onDecided 审计)由宿主注入,
//     回调抛错只记账不阻断状态机(fail open)。
// M2(生成器注册 + outbox 投递器 + 模型工具):
//   - registerGenerator(kind, fn):插件注入扫描/模板逻辑,底座只渲染入队(零业务红线);
//     seed 的 channel/to/subject/body 均可为 {{var}} 模板,统一经 renderTemplate 单遍渲染。
//   - scan(kind):执行生成器 → 渲染 → 入队 pending(等人工审批);task-queue 任务到期时
//     经 executor 或隔离会话工具调用本链路即「定时扫描生成草稿」。
//   - extension 暴露 draft_scan/draft_list/draft_show 三个模型工具;
//     approve/reject/edit/deliver 不作为模型工具 —— 人工决策红线,仅 service API 供宿主/UI 调用。
//   - createOutboxDeliverer(stateDir):MOCK 落盘 <stateDir>/outbox/*.json(对齐 mailer 插件格式),
//     作为 outbox 唯一入口的底座实现;真实 SMTP 等通道由宿主注入 deliverer。

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export type DraftStatus = 'pending' | 'approved' | 'rejected' | 'sent' | 'expired'

export interface DraftItem {
  id: string
  /** 业务种类标识(插件定义,如 'crm.followup');底座不解释 */
  kind: string
  /** 生成所用模板标识(记录用;底座不解析) */
  templateId?: string
  /** 渲染结果:channel/to 语义由插件定义(如 email + 邮箱地址);body 为最终正文 */
  rendered: { channel: string; to?: string; subject?: string; body: string }
  /** 渲染变量(记录用,供审计回溯) */
  variables: Record<string, string>
  status: DraftStatus
  /** 创建时刻(毫秒时间戳) */
  createdAt: number
  /** 决策时刻(approve/reject 时写入) */
  decidedAt?: number
  /** 决策人(approve/reject 时写入) */
  decidedBy?: string
  /** 来源溯源(规则/记忆引用;插件注入) */
  source: { ruleId?: string; memoryRefs?: string[] }
}

/** 投递器:approved 草稿经此唯一出口(outbox)投递;抛错保持 approved 可重试 */
export type DraftDeliverer = (draft: DraftItem) => Promise<void> | void

/** 草稿种子(M2):插件生成器的产出;channel/to/subject/body 均可为 {{var}} 模板,底座统一渲染 */
export interface DraftSeed {
  /** 业务种类(插件定义;底座不解释) */
  kind: string
  templateId?: string
  /** 渠道标识(插件定义,如 email/telegram);可含 {{var}} */
  channel: string
  /** 渠道内投递目标(如邮箱地址/chat id);可含 {{var}} */
  to?: string
  subject?: string
  /** 正文模板;渲染后即最终正文 */
  body: string
  /** 渲染变量(同时记入 DraftItem 供审计回溯) */
  variables: Record<string, string>
  source?: { ruleId?: string; memoryRefs?: string[] }
}

/** 生成器(M2):插件注入「扫描业务数据 + 决定生成什么」;底座只负责渲染入队(零业务红线) */
export type DraftGenerator = () => Promise<DraftSeed[]> | DraftSeed[]

export interface DraftGateOptions {
  stateDir: string
  /** 投递器(outbox 唯一入口);缺省直接置 sent(空投,测试用) */
  deliverer?: DraftDeliverer
  /** 决策回调(approve/reject 后触发;审计用),抛错不影响状态机 */
  onDecided?: (draft: DraftItem) => void
  /** pending 超时自动过期;0 = 禁用(默认) */
  ttlMs?: number
  /** M3:事件回调(每次状态落盘后触发,created/updated 全事件;SSE 桥接用),抛错不影响状态机 */
  onEvent?: (event: DraftEvent) => void
}

export interface DraftGate {
  /** 入队:生成 id/状态/时间戳,落 draft.created */
  enqueue(item: Omit<DraftItem, 'id' | 'status' | 'createdAt'>): Promise<DraftItem>
  list(filter?: { status?: DraftStatus }): Promise<DraftItem[]>
  get(id: string): DraftItem | undefined
  /** 批准(仅 pending):pending → approved —— 人工决策,仅宿主/UI 调用,不作模型工具 */
  approve(id: string, by: string): Promise<DraftItem>
  /** 拒绝(仅 pending):pending → rejected(终态) —— 人工决策,仅宿主/UI 调用 */
  reject(id: string, by: string): Promise<DraftItem>
  /** 修正正文(仅 pending):body 更新,保持 pending 重审 —— 人工决策,仅宿主/UI 调用 */
  edit(id: string, body: string): Promise<DraftItem>
  /** 投递(仅 approved):approved → sent;幂等;投递器抛错保持 approved —— 仅宿主/UI 调用 */
  deliver(id: string): Promise<DraftItem>
  /** TTL 清扫:pending 且 createdAt+ttlMs 已过 → expired;返回本次过期项;now 可注入(测试用) */
  expireSweep(now?: number): DraftItem[]
  /** {{var}} 字面单遍替换;缺失变量降级空串;防二次解析 */
  renderTemplate(tpl: string, vars: Record<string, string>): string
  /** M2:注册草稿生成器(插件注入扫描/模板逻辑);同 kind 重复注册覆盖 */
  registerGenerator(kind: string, generator: DraftGenerator): void
  /** M2:执行生成器 → 渲染 → 入队 pending;返回本次入队草稿;未注册 kind 抛错 */
  scan(kind: string): Promise<DraftItem[]>
  /** M2:模型工具集(draft_scan/draft_list/draft_show);审批/投递不在此(人工红线) */
  readonly extension: Extension
}

// ---------------------------------------------------------------------------
// 事件流(drafts.jsonl append-only)
// ---------------------------------------------------------------------------

type DraftEvent =
  | { time: number; kind: 'draft.created'; draft: DraftItem }
  | { time: number; kind: 'draft.updated'; draft: DraftItem }

// ---------------------------------------------------------------------------
// 主闭包
// ---------------------------------------------------------------------------

export function createDraftGate(opts: DraftGateOptions): DraftGate {
  const file = join(opts.stateDir, 'drafts.jsonl').replaceAll('\\', '/')
  const ttlMs = opts.ttlMs ?? 0

  const drafts = new Map<string, DraftItem>()
  let seq = 0

  function append(event: DraftEvent): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存状态(对齐 task-queue/DataBus 容错)
    }
  }

  function persist(draft: DraftItem, kind: 'draft.created' | 'draft.updated'): void {
    const event: DraftEvent = { time: Date.now(), kind, draft }
    append(event)
    try {
      opts.onEvent?.(event)
    } catch {
      // SSE 桥接失败不阻断状态机(fail open)
    }
  }

  function requireDraft(id: string): DraftItem {
    const draft = drafts.get(id)
    if (!draft) throw new Error(`草稿不存在:${id}`)
    return draft
  }

  function requirePending(id: string): DraftItem {
    const draft = requireDraft(id)
    if (draft.status !== 'pending') throw new Error(`仅 pending 可操作,当前 ${draft.status}:${id}`)
    return draft
  }

  // 重启回读:逐行重建内存状态;半行/坏行跳过;序号从已见 id 恢复
  if (existsSync(file)) {
    try {
      const lines = readFileSync(file, 'utf8').split('\n')
      for (const line of lines) {
        if (line.trim().length === 0) continue
        try {
          const event = JSON.parse(line) as DraftEvent
          if (!event?.draft?.id) continue
          drafts.set(event.draft.id, event.draft)
          const n = Number(event.draft.id.slice(2))
          if (Number.isInteger(n) && n > seq) seq = n
        } catch {
          // 半行(并发写入)跳过
        }
      }
    } catch {
      // 整文件读失败按空状态启动(不阻断)
    }
  }

  async function enqueue(item: Omit<DraftItem, 'id' | 'status' | 'createdAt'>): Promise<DraftItem> {
    seq++
    const draft: DraftItem = { ...item, id: `d-${seq}`, status: 'pending', createdAt: Date.now() }
    drafts.set(draft.id, draft)
    persist(draft, 'draft.created')
    return draft
  }

  async function list(filter?: { status?: DraftStatus }): Promise<DraftItem[]> {
    const all = [...drafts.values()]
    return filter?.status ? all.filter((d) => d.status === filter.status) : all
  }

  async function decide(id: string, by: string, status: 'approved' | 'rejected'): Promise<DraftItem> {
    const draft = requirePending(id)
    draft.status = status
    draft.decidedAt = Date.now()
    draft.decidedBy = by
    persist(draft, 'draft.updated')
    try {
      opts.onDecided?.(draft)
    } catch {
      // 审计回调失败不阻断状态机(fail open)
    }
    return draft
  }

  async function approve(id: string, by: string): Promise<DraftItem> {
    return decide(id, by, 'approved')
  }

  async function reject(id: string, by: string): Promise<DraftItem> {
    return decide(id, by, 'rejected')
  }

  async function edit(id: string, body: string): Promise<DraftItem> {
    const draft = requirePending(id)
    draft.rendered = { ...draft.rendered, body }
    delete draft.decidedAt
    delete draft.decidedBy
    persist(draft, 'draft.updated')
    return draft
  }

  async function deliver(id: string): Promise<DraftItem> {
    const draft = requireDraft(id)
    if (draft.status === 'sent') return draft // 幂等:已投递直接返回
    if (draft.status !== 'approved') throw new Error(`未获批准,拒绝投递:${id}`)
    await opts.deliverer?.(draft) // 抛错则下方不执行,保持 approved 可重试
    draft.status = 'sent'
    persist(draft, 'draft.updated')
    return draft
  }

  function expireSweep(now?: number): DraftItem[] {
    if (ttlMs <= 0) return []
    const at = now ?? Date.now()
    const expired: DraftItem[] = []
    for (const draft of drafts.values()) {
      if (draft.status !== 'pending') continue
      if (at - draft.createdAt >= ttlMs) {
        draft.status = 'expired'
        persist(draft, 'draft.updated')
        expired.push(draft)
      }
    }
    return expired
  }

  function renderTemplate(tpl: string, vars: Record<string, string>): string {
    // 回调式单遍替换:替换值不会再被扫描,天然防二次解析
    return tpl.replace(/\{\{([^}]+)\}\}/g, (_match, key: string) => {
      const k = key.trim()
      return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k] ?? '') : ''
    })
  }

  // -------------------------------------------------------------------------
  // M2:生成器注册 + scan(渲染入队 pending,等人工审批)
  // -------------------------------------------------------------------------

  const generators = new Map<string, DraftGenerator>()

  function registerGenerator(kind: string, generator: DraftGenerator): void {
    generators.set(kind, generator)
  }

  async function scan(kind: string): Promise<DraftItem[]> {
    const generator = generators.get(kind)
    if (!generator) throw new Error(`未注册草稿生成器:${kind}`)
    const seeds = await generator()
    const created: DraftItem[] = []
    for (const seed of seeds) {
      const vars = seed.variables ?? {}
      created.push(
        await enqueue({
          kind: seed.kind,
          templateId: seed.templateId,
          rendered: {
            channel: renderTemplate(seed.channel, vars),
            to: seed.to ? renderTemplate(seed.to, vars) : undefined,
            subject: seed.subject ? renderTemplate(seed.subject, vars) : undefined,
            body: renderTemplate(seed.body, vars),
          },
          variables: vars,
          source: seed.source ?? {},
        }),
      )
    }
    return created
  }

  // -------------------------------------------------------------------------
  // M2:模型工具(扫描+只读;approve/reject/edit/deliver 不在此 —— 人工决策红线)
  // -------------------------------------------------------------------------

  function draftSummary(d: DraftItem): string {
    const parts = [`id=${d.id}`, `kind=${d.kind}`, `status=${d.status}`]
    if (d.rendered.to) parts.push(`to=${d.rendered.to}`)
    if (d.rendered.subject) parts.push(`subject=${d.rendered.subject}`)
    return parts.join(' ')
  }

  const draftScanTool = defineTool({
    name: 'draft_scan',
    description: '执行草稿生成器:扫描业务数据生成待审草稿(入队 pending 等人工审批;不投递)',
    parameters: Type.Object({
      kind: Type.String({ description: '生成器种类(插件注册时定义)' }),
    }),
    async execute(args) {
      const created = await scan(args.kind)
      if (created.length === 0) return { output: [{ type: 'text', text: '本次扫描无新草稿' }] }
      return { output: [{ type: 'text', text: created.map(draftSummary).join('\n') }] }
    },
  })

  const draftListTool = defineTool({
    name: 'draft_list',
    description: '列出草稿(可按状态过滤;含 id/kind/status/to/subject)',
    parameters: Type.Object({
      status: Type.Optional(
        Type.Union([
          Type.Literal('pending'),
          Type.Literal('approved'),
          Type.Literal('rejected'),
          Type.Literal('sent'),
          Type.Literal('expired'),
        ]),
      ),
    }),
    async execute(args) {
      const all = await list(args.status ? { status: args.status } : undefined)
      if (all.length === 0) return { output: [{ type: 'text', text: '(无草稿)' }] }
      return { output: [{ type: 'text', text: all.map(draftSummary).join('\n') }] }
    },
  })

  const draftShowTool = defineTool({
    name: 'draft_show',
    description: '查看草稿完整内容(channel/to/subject/body/变量/来源)',
    parameters: Type.Object({ id: Type.String() }),
    async execute(args) {
      const draft = drafts.get(args.id)
      if (!draft) return { output: [{ type: 'text', text: `草稿不存在:${args.id}` }] }
      const text = [
        `id=${draft.id} kind=${draft.kind} status=${draft.status}`,
        `channel=${draft.rendered.channel}${draft.rendered.to ? ` to=${draft.rendered.to}` : ''}`,
        draft.rendered.subject ? `subject=${draft.rendered.subject}` : '',
        'body:',
        draft.rendered.body,
        `variables=${JSON.stringify(draft.variables)}`,
        draft.source.ruleId ? `ruleId=${draft.source.ruleId}` : '',
      ]
        .filter(Boolean)
        .join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({
    name: 'draft-gate',
    tools: [draftScanTool, draftListTool, draftShowTool],
  })

  return {
    enqueue,
    list,
    get: (id: string) => drafts.get(id),
    approve,
    reject,
    edit,
    deliver,
    expireSweep,
    renderTemplate,
    registerGenerator,
    scan,
    extension,
  }
}

// ---------------------------------------------------------------------------
// M2:outbox 投递器(MOCK 落盘,对齐 mailer 插件 outbox 格式)
// ---------------------------------------------------------------------------

/**
 * MOCK 投递器:approved 草稿落盘 <stateDir>/outbox/*.json(不真发)。
 * 作为 outbox 唯一入口的底座实现;真实 SMTP/Telegram 等通道由宿主注入 deliverer。
 */
export function createOutboxDeliverer(stateDir: string): DraftDeliverer {
  const outboxDir = join(stateDir, 'outbox').replaceAll('\\', '/')
  let seq = 0
  return (draft) => {
    seq++
    const file = join(
      outboxDir,
      `${new Date().toISOString().replace(/[:.]/g, '-')}-${String(seq).padStart(3, '0')}.json`,
    )
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(
      file,
      JSON.stringify(
        {
          draftId: draft.id,
          kind: draft.kind,
          channel: draft.rendered.channel,
          to: draft.rendered.to ?? null,
          subject: draft.rendered.subject ?? null,
          body: draft.rendered.body,
          mock: true,
          at: new Date().toISOString(),
        },
        null,
        2,
      ),
      'utf8',
    )
  }
}
