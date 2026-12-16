// durable/decision-review-native.ts — 决策审查系统(v2.7,直接对标 OpenWorker decision_reviewer/review_facts/reviewer)。
// 分工红线:审批闸门管「权限」(能不能做),本模块管「质量」(做得对不对)——互补不重叠。
// 链路:afterTool 钩子自动捕获全部工具决策(零遗漏) → review_facts(零 LLM 机械事实:工具/参数/结果/风险标记)
//   → reviewer(注入式:LLM 或启发式,产出 verdict: pass|flag|reject + 理由;缺省 = pending 待人工)
//   → defineDoc(ar.decision.review, append-only 持久化+重启回读) → 只读工具面(decision_review_list/get)。
// 零业务:风险标记是机制词表(写/删/外发/资金/覆盖),不解释具体业务。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, hook, ToolTask, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export type DecisionVerdict = 'pending' | 'pass' | 'flag' | 'reject'

/** type 别名(非 interface)以满足 pi-durable defineDoc 的 JsonObject 约束 */
export type DecisionFacts = {
  tool: string
  argsSummary: string
  resultSummary: string
  /** 机制风险标记:write/delete/send/money/override 等(词表匹配,零业务) */
  riskHints: string[]
  ok: boolean
}

export type DecisionReviewRecord = {
  id: string
  at: string
  tool: string
  argsSummary: string
  resultSummary: string
  facts: DecisionFacts
  verdict: DecisionVerdict
  /** 审查者:inject reviewer 名/LLM 模型/'manual'(人工) */
  reviewer?: string
  rationale?: string
}

type ReviewState = {
  seq: number
  reviews: DecisionReviewRecord[]
}

function initialState(): ReviewState {
  return { seq: 0, reviews: [] }
}

export const DecisionReviewDoc = defineDoc<ReviewState>({
  kind: 'ar.decision.review',
  version: 1,
  scope: 'session',
  initial: initialState,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.decision.review: 无法迁移版本 ${fromVersion}`)
    return value as ReviewState
  },
})

// ---------------------------------------------------------------------------
// 事实提取(review_facts 对标:零 LLM 机械,零幻觉)
// ---------------------------------------------------------------------------

const RISK_HINTS: Array<{ hint: string; label: string }> = [
  { hint: 'write', label: 'write' },
  { hint: 'edit', label: 'write' },
  { hint: 'delete', label: 'delete' },
  { hint: 'remove', label: 'delete' },
  { hint: 'send', label: 'send' },
  { hint: 'post', label: 'send' },
  { hint: 'deliver', label: 'send' },
  { hint: 'price', label: 'money' },
  { hint: 'pay', label: 'money' },
  { hint: 'order', label: 'money' },
  { hint: 'bash', label: 'exec' },
  { hint: 'code_mode', label: 'exec' },
  { hint: 'cancel', label: 'override' },
  { hint: 'overwrite', label: 'override' },
]

function riskHintsOf(tool: string): string[] {
  const lowered = tool.toLowerCase()
  return RISK_HINTS.filter((r) => lowered.includes(r.hint)).map((r) => r.label)
}

function textOf(result: { output?: Array<{ type?: string; text?: string }> } | undefined): string {
  const parts: string[] = []
  for (const item of result?.output ?? []) {
    if (item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
  }
  return parts.join('\n')
}

function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

export function buildFacts(tool: string, args: Record<string, unknown>, result: { output?: Array<{ type?: string; text?: string }> } | undefined, ok: boolean): DecisionFacts {
  let argsSummary = ''
  try {
    argsSummary = clip(JSON.stringify(args ?? {}), 300)
  } catch {
    argsSummary = '(args 序列化失败)'
  }
  const resultText = textOf(result)
  return {
    tool,
    argsSummary,
    resultSummary: clip(resultText, 400),
    riskHints: riskHintsOf(tool),
    ok,
  }
}

// ---------------------------------------------------------------------------
// 服务
// ---------------------------------------------------------------------------

export interface DecisionReviewRecord_ extends DecisionReviewRecord {}

export interface NativeDecisionReviewService {
  readonly extension: Extension
  /** 宿主/钩子捕获一条决策(自动 verdict=pending;注入 reviewer 时立即自动审查) */
  capture(input: { tool: string; args?: Record<string, unknown>; result?: { output?: Array<{ type?: string; text?: string }> }; ok?: boolean; agentId?: string; sessionId?: string }): Promise<DecisionReviewRecord>
  /** 人工/注入审查:设置 verdict + 理由 */
  review(id: string, verdict: Exclude<DecisionVerdict, 'pending'>, opts?: { reviewer?: string; rationale?: string }): Promise<DecisionReviewRecord | null>
  list(opts?: { verdict?: DecisionVerdict; limit?: number }): Promise<DecisionReviewRecord[]>
  get(id: string): Promise<DecisionReviewRecord | null>
  /** 待审查计数(面板徽标) */
  pendingCount(): Promise<number>
}

export interface DecisionReviewOptions {
  stateDir: string
  /** 注入式自动审查器:capture 后立即对 pending 记录出 verdict(LLM 或启发式;缺省 = 留 pending 待人工) */
  reviewer?: (record: DecisionReviewRecord) => Promise<{ verdict: Exclude<DecisionVerdict, 'pending'>; rationale?: string; reviewer?: string }> | { verdict: Exclude<DecisionVerdict, 'pending'>; rationale?: string; reviewer?: string }
  /** 自动审查只对带风险标记的决策触发(缺省 true;全量审查设 false) */
  riskyOnly?: boolean
}

export function createDecisionReview(harness: Harness, opts: DecisionReviewOptions): NativeDecisionReviewService {
  const context: Context = BACKGROUND_CONTEXT

  function mutate<T>(change: (store: ReviewState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(DecisionReviewDoc)
      // JSON 洗白(tracker 代理不外漏)
      return JSON.parse(JSON.stringify(change(doc))) as T
    }, context)
  }

  async function readState(): Promise<ReviewState> {
    const snapshot = await harness.snapshot(DecisionReviewDoc, context)
    return snapshot ?? initialState()
  }

  const service: NativeDecisionReviewService = {
    extension: defineExtension({ name: 'decision-review', tools: [] }),
    async capture(input) {
      const facts = buildFacts(input.tool, input.args ?? {}, input.result, input.ok ?? true)
      const created = await mutate((store) => {
        const record: DecisionReviewRecord = {
          id: `dr-${++store.seq}`,
          at: new Date().toISOString(),
          tool: input.tool,
          argsSummary: facts.argsSummary,
          resultSummary: facts.resultSummary,
          facts,
          verdict: 'pending',
        }
        store.reviews.push(record)
        if (store.reviews.length > 500) store.reviews.splice(0, store.reviews.length - 500)
        return true
      })
      void created
      const record = (await readState()).reviews.find((r) => r.tool === input.tool && r.verdict === 'pending')
      const final = record ?? (await readState()).reviews[(await readState()).reviews.length - 1]!
      // 自动审查器:带风险标记(或全量)立即出 verdict
      if (opts.reviewer && (!opts.riskyOnly || final.facts.riskHints.length > 0)) {
        try {
          const v = await opts.reviewer(final)
          return (await service.review(final.id, v.verdict, { rationale: v.rationale, reviewer: v.reviewer ?? 'auto' })) ?? final
        } catch {
          // 审查器失败 → 留 pending(诚实,不伪装已审)
        }
      }
      return final
    },
    async review(id, verdict, reviewOpts) {
      let updated: DecisionReviewRecord | null = null
      await mutate((store) => {
        const record = store.reviews.find((r) => r.id === id)
        if (record) {
          record.verdict = verdict
          record.reviewer = reviewOpts?.reviewer ?? 'manual'
          record.rationale = reviewOpts?.rationale
          updated = JSON.parse(JSON.stringify(record)) as DecisionReviewRecord
        }
        return true
      })
      return updated
    },
    async list(listOpts) {
      const { reviews } = await readState()
      const filtered = listOpts?.verdict ? reviews.filter((r) => r.verdict === listOpts.verdict) : reviews
      return filtered.slice(-(listOpts?.limit ?? 100)).map((r) => ({ ...r, facts: { ...r.facts } }))
    },
    async get(id) {
      const { reviews } = await readState()
      const record = reviews.find((r) => r.id === id)
      return record ? { ...record, facts: { ...record.facts } } : null
    },
    async pendingCount() {
      const { reviews } = await readState()
      return reviews.filter((r) => r.verdict === 'pending').length
    },
  }

  // 只读工具面(审查/处置由宿主与注入 reviewer 完成,AI 不得自改 verdict)
  const listTool = defineTool({
    name: 'decision_review_list',
    description: '决策审查清单(只读):每条=一次有副作用的工具决策,含事实与 verdict(pass/flag/reject/pending)',
    parameters: Type.Object({
      verdict: Type.Optional(Type.String({ description: '过滤:pending/pass/flag/reject' })),
    }),
    async execute(args) {
      const verdict = ['pending', 'pass', 'flag', 'reject'].includes(String(args.verdict)) ? (String(args.verdict) as DecisionVerdict) : undefined
      const rows = await service.list({ ...(verdict ? { verdict } : {}), limit: 50 })
      const text = rows.length
        ? rows
            .map((r) => `- ${r.id} ${r.tool} [${r.verdict}]${r.facts.riskHints.length ? ` 风险:${r.facts.riskHints.join('/')}` : ''} ${r.rationale ?? ''}`)
            .join('\n')
        : '(无决策记录)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const getTool = defineTool({
    name: 'decision_review_get',
    description: '读一条决策审查全文(事实/理由)',
    parameters: Type.Object({ id: Type.String() }),
    async execute(args) {
      const record = await service.get(String(args.id))
      if (!record) return { output: [{ type: 'text', text: `[未找到] ${String(args.id)}` }] }
      return {
        output: [
          {
            type: 'text',
            text: `${record.id} ${record.tool} [${record.verdict}]\n参数:${record.argsSummary}\n结果:${record.resultSummary}\n风险:${record.facts.riskHints.join('/') || '无'}\n理由:${record.rationale ?? '(待审)'}`,
          },
        ],
      }
    },
  })

  // afterTool 钩子:自动捕获全部工具决策(零遗漏;异常不阻断主流程)
  const extension = defineExtension({
    name: 'decision-review',
    tools: [listTool, getTool],
    hooks: [
      hook(ToolTask, {
        afterTool(call, result, _api, _context) {
          void (async () => {
            const callRec = call as unknown as { toolName?: string; name?: string; args?: Record<string, unknown> }
            const toolName = String(callRec.toolName ?? callRec.name ?? '')
            if (!toolName) return
            await service.capture({
              tool: toolName,
              ...(callRec.args ? { args: callRec.args } : {}),
              ...(result as { output?: Array<{ type?: string; text?: string }> } | undefined),
              ok: true,
            })
          })().catch(() => undefined)
          return result
        },
      }),
    ],
  })

  return { ...service, extension }
}
