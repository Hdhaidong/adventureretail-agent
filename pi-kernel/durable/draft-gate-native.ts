// durable/draft-gate-native.ts — 待审草稿闸门(官方 pi-durable 原语版,SAW v2 迁移 m1-2)。
// 与旧 draft-gate.ts 并行(M2 收口前旧模块保留):治理语义/事件流/工具面与旧版对齐,
// 底座从「自研 JSONL replay 重建状态」换成官方原语:
//   - 草稿元数据真相源 = defineDoc session 单例(ar.draft.gate.store;旧 drafts.jsonl 降级为审计流)
//   - 纯状态机治理(无官方任务承载):单次定时执行属 task-queue(m1-1),排队投递属 m1-5,不在本模块
// 状态机: pending →approve→ approved →deliver→ sent;pending →reject→ rejected;
//   pending →edit→ pending(修正正文重审);pending →TTL→ expired(ttlMs 默认 0 禁用)。
// 五不变量: ①sent 只能从 approved 迁入;②只有 pending 可 approve/reject/edit;
//   ③deliver 幂等(已 sent 直接返回);④投递器抛错保持 approved(可重试,错误上抛);
//   ⑤TTL 默认 0(不自动过期)。
// 审批四操作(approve/reject/edit/deliver)仅 service API —— 人工决策红线,不作模型工具;
// 模型工具 draft_scan/draft_list/draft_show 与旧版同面(生成器由插件注入,底座零业务红线)。

import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { copyJson, type Context } from '@earendil-works/chord'
import {
  defineDoc,
  defineExtension,
  defineTool,
  type Extension,
  type Harness,
  type Tx,
} from '@earendil-works/pi-durable'
// 治理类型本地 type alias:官方 Doc 泛型约束 JsonObject,interface 无隐式索引签名、
// type alias 有;字段与旧 draft-gate.ts 逐字一致,M2 删旧模块后本模块即单一真相源。
// 消费方契约(DraftDeliverer/DraftSeed/DraftGenerator/outbox 投递器)仍自旧模块 re-export
// (re-export 不引入本地作用域,本地引用的类型须显式 import)。
import type { DraftDeliverer, DraftGenerator } from './draft-gate.ts'
export type { DraftDeliverer, DraftSeed, DraftGenerator } from './draft-gate.ts'
export { createOutboxDeliverer } from './draft-gate.ts'

export type DraftStatus = 'pending' | 'approved' | 'rejected' | 'sent' | 'expired'

export type DraftItem = {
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
  /** 决策时刻(approve/reject 时写入;edit 重审时清除) */
  decidedAt?: number
  /** 决策人(approve/reject 时写入;edit 重审时清除) */
  decidedBy?: string
  /** 来源溯源(规则/记忆引用;插件注入) */
  source: { ruleId?: string; memoryRefs?: string[] }
}

export type DraftEvent =
  | { time: number; kind: 'draft.created'; draft: DraftItem }
  | { time: number; kind: 'draft.updated'; draft: DraftItem }

const PLAIN = { omitUndefinedProperties: true } as const

// ---------------------------------------------------------------------------
// 草稿元数据真相源:session 单例 Doc
// ---------------------------------------------------------------------------

type DraftGateStoreState = {
  /** 已分配草稿序号(d-N) */
  seq: number
  /** 草稿表(key=草稿 id) */
  drafts: Record<string, DraftItem>
}

function initialStore(): DraftGateStoreState {
  return { seq: 0, drafts: {} }
}

export const DraftGateStoreDoc = defineDoc<DraftGateStoreState>({
  kind: 'ar.draft.gate.store',
  version: 1,
  scope: 'session',
  initial: initialStore,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.draft.gate.store: 无法迁移版本 ${fromVersion}`)
    return value as DraftGateStoreState
  },
})

// ---------------------------------------------------------------------------
// service 接口(旧 DraftGate 形状;Doc 事务化后查询/变更方法均 async)
// ---------------------------------------------------------------------------

export interface NativeDraftGateOptions {
  stateDir: string
  /** 投递器(outbox 唯一入口);缺省直接置 sent(空投,测试用) */
  deliverer?: DraftDeliverer
  /** 决策回调(approve/reject 后触发;审计用),抛错不影响状态机 */
  onDecided?: (draft: DraftItem) => void
  /** pending 超时自动过期;0 = 禁用(默认) */
  ttlMs?: number
  /** 事件回调(每次状态落盘后触发,created/updated 全事件;SSE 桥接用),抛错不影响状态机 */
  onEvent?: (event: DraftEvent) => void
}

export interface NativeDraftGateService {
  readonly extension: Extension
  /** 入队:生成 id/状态/时间戳,落 draft.created */
  enqueue(item: Omit<DraftItem, 'id' | 'status' | 'createdAt'>): Promise<DraftItem>
  list(filter?: { status?: DraftStatus }): Promise<DraftItem[]>
  get(id: string): Promise<DraftItem | undefined>
  /** 批准(仅 pending):pending → approved —— 人工决策,仅宿主/UI 调用,不作模型工具 */
  approve(id: string, by: string): Promise<DraftItem>
  /** 拒绝(仅 pending):pending → rejected(终态) —— 人工决策,仅宿主/UI 调用 */
  reject(id: string, by: string): Promise<DraftItem>
  /** 修正正文(仅 pending):body 更新,保持 pending 重审 —— 人工决策,仅宿主/UI 调用 */
  edit(id: string, body: string): Promise<DraftItem>
  /** 投递(仅 approved):approved → sent;幂等;投递器抛错保持 approved —— 仅宿主/UI 调用 */
  deliver(id: string): Promise<DraftItem>
  /** TTL 清扫:pending 且 createdAt+ttlMs 已过 → expired;返回本次过期项;now 可注入(测试用) */
  expireSweep(now?: number): Promise<DraftItem[]>
  /** {{var}} 字面单遍替换;缺失变量降级空串;防二次解析 */
  renderTemplate(tpl: string, vars: Record<string, string>): string
  /** 注册草稿生成器(插件注入扫描/模板逻辑);同 kind 重复注册覆盖 */
  registerGenerator(kind: string, generator: DraftGenerator): void
  /** 执行生成器 → 渲染 → 入队 pending;返回本次入队草稿;未注册 kind 抛错 */
  scan(kind: string): Promise<DraftItem[]>
}

// ---------------------------------------------------------------------------
// 主闭包
// ---------------------------------------------------------------------------

export async function createDraftGateNative(
  harness: Harness,
  opts: NativeDraftGateOptions,
): Promise<NativeDraftGateService> {
  const context: Context = BACKGROUND_CONTEXT
  const file = join(opts.stateDir, 'drafts.jsonl').replaceAll('\\', '/')
  const ttlMs = opts.ttlMs ?? 0

  function append(event: DraftEvent): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断状态(对齐 task-queue-native 容错);元数据真相源在官方 Doc
    }
    try {
      opts.onEvent?.(event)
    } catch {
      // SSE 桥接失败不阻断状态机(fail open)
    }
  }

  /** 元数据事务:tx.doc 直改(官方 Draft 语义),copyJson 快照离开事务 */
  function mutate<T>(change: (store: DraftGateStoreState) => T | Promise<T>): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(DraftGateStoreDoc)
      return change(doc)
    }, context)
  }

  async function readStore(): Promise<DraftGateStoreState> {
    const snapshot = await harness.snapshot(DraftGateStoreDoc, context)
    return snapshot ?? initialStore()
  }

  /** 事务内复核 pending(approve/reject/edit 共用) */
  function requirePendingTx(store: DraftGateStoreState, id: string): DraftItem {
    const draft = store.drafts[id]
    if (!draft) throw new Error(`草稿不存在:${id}`)
    if (draft.status !== 'pending') throw new Error(`仅 pending 可操作,当前 ${draft.status}:${id}`)
    return draft
  }

  async function enqueue(item: Omit<DraftItem, 'id' | 'status' | 'createdAt'>): Promise<DraftItem> {
    const created = await mutate((store) => {
      store.seq += 1
      const base = copyJson(item, PLAIN) as Omit<DraftItem, 'id' | 'status' | 'createdAt'>
      const draft: DraftItem = {
        ...base,
        id: `d-${store.seq}`,
        status: 'pending',
        createdAt: Date.now(),
      }
      store.drafts[draft.id] = draft
      return copyJson(draft, PLAIN) as DraftItem
    })
    append({ time: Date.now(), kind: 'draft.created', draft: created })
    return created
  }

  async function list(filter?: { status?: DraftStatus }): Promise<DraftItem[]> {
    const store = await readStore()
    const all = Object.values(store.drafts).sort((a, b) => a.createdAt - b.createdAt)
    return filter?.status ? all.filter((d) => d.status === filter.status) : all
  }

  async function getDraft(id: string): Promise<DraftItem | undefined> {
    const store = await readStore()
    return store.drafts[id]
  }

  async function decide(id: string, by: string, status: 'approved' | 'rejected'): Promise<DraftItem> {
    const decided = await mutate((store) => {
      const draft = requirePendingTx(store, id)
      draft.status = status
      draft.decidedAt = Date.now()
      draft.decidedBy = by
      return copyJson(draft, PLAIN) as DraftItem
    })
    append({ time: Date.now(), kind: 'draft.updated', draft: decided })
    try {
      opts.onDecided?.(decided)
    } catch {
      // 审计回调失败不阻断状态机(fail open)
    }
    return decided
  }

  async function approve(id: string, by: string): Promise<DraftItem> {
    return decide(id, by, 'approved')
  }

  async function reject(id: string, by: string): Promise<DraftItem> {
    return decide(id, by, 'rejected')
  }

  async function edit(id: string, body: string): Promise<DraftItem> {
    const edited = await mutate((store) => {
      const draft = requirePendingTx(store, id)
      draft.rendered = { ...draft.rendered, body }
      // 旧版 delete decidedAt/decidedBy:native 置 undefined,由 PLAIN(omitUndefinedProperties)
      // 在快照/checkpoint 落盘时剥离(对齐 task-queue-native 的 lastError=undefined 先例)
      draft.decidedAt = undefined
      draft.decidedBy = undefined
      return copyJson(draft, PLAIN) as DraftItem
    })
    append({ time: Date.now(), kind: 'draft.updated', draft: edited })
    return edited
  }

  async function deliver(id: string): Promise<DraftItem> {
    // 快照预检:已 sent 幂等返回;未批准拒绝(投递器不触发)
    const snapshot = await readStore()
    const existing = snapshot.drafts[id]
    if (!existing) throw new Error(`草稿不存在:${id}`)
    if (existing.status === 'sent') return existing
    if (existing.status !== 'approved') throw new Error(`未获批准,拒绝投递:${id}`)
    // 投递器抛错:下方事务不执行,保持 approved 可重试(错误上抛供调用方记账)
    await opts.deliverer?.(existing)
    const { changed, draft: sent } = await mutate((store) => {
      const draft = store.drafts[id]
      if (!draft) throw new Error(`草稿不存在:${id}`)
      // 事务内复核:并发下已被推进则按现状处理(幂等返回,不重复发事件)
      if (draft.status === 'sent') return { changed: false, draft: copyJson(draft, PLAIN) as DraftItem }
      if (draft.status !== 'approved') throw new Error(`未获批准,拒绝投递:${id}`)
      draft.status = 'sent'
      return { changed: true, draft: copyJson(draft, PLAIN) as DraftItem }
    })
    if (changed) append({ time: Date.now(), kind: 'draft.updated', draft: sent })
    return sent
  }

  async function expireSweep(nowInput?: number): Promise<DraftItem[]> {
    if (ttlMs <= 0) return []
    const at = nowInput ?? Date.now()
    const expired = await mutate((store) => {
      const out: DraftItem[] = []
      for (const id of Object.keys(store.drafts)) {
        const draft = store.drafts[id]
        if (!draft || draft.status !== 'pending') continue
        if (at - draft.createdAt >= ttlMs) {
          draft.status = 'expired'
          out.push(copyJson(draft, PLAIN) as DraftItem)
        }
      }
      return copyJson(out, PLAIN) as DraftItem[]
    })
    for (const draft of expired) {
      append({ time: Date.now(), kind: 'draft.updated', draft })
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
  // 生成器注册 + scan(渲染入队 pending,等人工审批)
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
  // 模型工具(扫描+只读;approve/reject/edit/deliver 不在此 —— 人工决策红线)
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
      const draft = await getDraft(args.id)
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
    name: 'draft-gate-native',
    tools: [draftScanTool, draftListTool, draftShowTool],
  })

  return {
    enqueue,
    list,
    get: getDraft,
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
