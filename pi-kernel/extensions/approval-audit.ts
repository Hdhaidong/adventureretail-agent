// extensions/approval-audit.ts — 审批闸门 + 审计落盘(durable 版,PLAN-v3 M2)。
// v0.9 kernel/approval.ts 语义平移:需审批工具执行前过闸(UI 人工确认 / 无 UI 默认拒绝);
// 决策条目经 onDecided 送出落盘,执行条目由 afterTool 钩子记录,统一追加 <stateDir>/audit.jsonl。
// check() 对非审批工具早退(approved/policy)不写审计;audit.jsonl 只记录需审批工具的决策 + 全部工具执行。

import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ToolTask, defineExtension, hook, type Extension, type ToolExecutionResult } from '@earendil-works/pi-durable'

export interface ApprovalUI {
  confirm(title: string, message: string): Promise<boolean>
}

export interface ApprovalCheckInput {
  tool: string
  input: Record<string, unknown>
  reason?: string
  /** 调用方判定该工具需要审批;缺省时以 require() 登记为准 */
  required?: boolean
}

export interface ApprovalDecision {
  approved: boolean
  via: 'user' | 'auto' | 'policy'
  reason?: string
}

/** 审计条目(决策):需审批工具的闸门判定 */
export type ApprovalDecisionEntry = {
  time: string
  tool: string
  inputSummary: string
  approved: boolean
  via: 'user' | 'auto' | 'policy'
  reason?: string
}

/** 审计条目(执行):每次工具执行的结果摘要(afterTool 记录) */
export type ApprovalExecutionEntry = {
  time: string
  tool: string
  inputSummary: string
  event: 'execution'
  isError: boolean
  outputSummary: string
}

export type ApprovalAuditEntry = ApprovalDecisionEntry | ApprovalExecutionEntry

export type ApprovalLogger = (level: 'info' | 'warn' | 'error', message: string) => void

/**
 * 审批闸门:对声明为「需审批」的工具,执行前必须过人工确认。
 * - 有 UI:setUI 注入 confirm,弹出确认框
 * - 无 UI(非交互模式):默认拒绝(安全优先),可配置 allow/deny
 * - 每次决定产出审计条目,经 onDecided 回调送出(由装配方落盘)
 */
export class ApprovalGate {
  private policies = new Map<string, { reason?: string }>()
  private ui: ApprovalUI | null = null
  /** 升级协议状态:同一(工具+参数)首次拒绝记 1,原样重试时才真正走人工确认(DSH 模式) */
  private escalations = new Map<string, number>()

  constructor(
    private readonly onDecided: (entry: ApprovalDecisionEntry) => void,
    private readonly headlessMode: 'deny' | 'allow' = 'deny',
    private readonly logger: ApprovalLogger = () => {},
  ) {}

  /** 声明某工具需要审批 */
  require(toolName: string, opts: { reason?: string } = {}): void {
    this.policies.set(toolName, opts)
  }

  isRequired(toolName: string): boolean {
    return this.policies.has(toolName)
  }

  /** 宿主在拿到可用 UI 后注入;传 null 表示回到无 UI 状态 */
  setUI(ui: ApprovalUI | null): void {
    this.ui = ui
  }

  async check(input: ApprovalCheckInput): Promise<ApprovalDecision> {
    // 需要审批的来源有二:策略登记(require)或调用方判定(autonomy 等传入 required)
    const required = input.required ?? this.policies.has(input.tool)
    if (!required) {
      return { approved: true, via: 'policy' }
    }
    const policy = this.policies.get(input.tool)
    const summary = JSON.stringify(input.input).slice(0, 300)
    const reason = policy?.reason ?? input.reason ?? '该工具为写操作,需人工确认。'
    let decision: ApprovalDecision
    if (this.ui) {
      const ok = await this.ui.confirm(`审批:${input.tool}`, `${reason}\n参数:${summary}`)
      decision = ok
        ? { approved: true, via: 'user' }
        : { approved: false, via: 'user', reason: '用户拒绝' }
    } else if (this.headlessMode === 'deny') {
      decision = { approved: false, via: 'auto', reason: '非交互模式且无审批 UI,默认拒绝' }
    } else {
      decision = { approved: true, via: 'auto', reason: '非交互模式,策略允许' }
    }
    this.onDecided({
      time: new Date().toISOString(),
      tool: input.tool,
      inputSummary: summary,
      approved: decision.approved,
      via: decision.via,
      reason: decision.reason ?? policy?.reason ?? input.reason,
    })
    this.logger('info', `审批「${input.tool}」:${decision.approved ? '通过' : '拒绝'}(${decision.via})`)
    return decision
  }

  /**
   * 升级协议(DSH 模式):需审批工具的两次握手。
   *   第 1 次调用:拒绝 + 机器可读升级提示(调用方按原样重试同一调用);
   *   第 2 次原样重试:此时才真正走人工确认(UI 弹窗 / headless 策略终裁)。
   * key = 工具 + 参数稳定序列化(参数不同视为新请求,重新握手)。
   */
  async checkWithEscalation(input: ApprovalCheckInput): Promise<ApprovalDecision & { escalationHint?: string }> {
    const required = input.required ?? this.policies.has(input.tool)
    if (!required) return { approved: true, via: 'policy' }
    const key = `${input.tool}:${stableInput(input.input)}`
    const prior = this.escalations.get(key) ?? 0
    if (prior === 0) {
      this.escalations.set(key, 1)
      return {
        approved: false,
        via: 'auto',
        reason: input.reason ?? this.policies.get(input.tool)?.reason ?? '写操作需人工确认(升级可用:按原样重试本调用)',
        escalationHint: ESCALATION_HINT,
      }
    }
    this.escalations.delete(key)
    return this.check({ ...input, required: true })
  }
}

/** 升级提示(机器可读,方括号标记对齐 DSH 体感) */
export const ESCALATION_HINT =
  '[approval: escalation available — retry this exact tool call once with the same parameters; the approval prompt asks the user]'

/** 参数稳定序列化(键排序,升级握手 key 用) */
function stableInput(input: Record<string, unknown>): string {
  const keys = Object.keys(input).sort()
  return keys.map((k) => `${k}=${JSON.stringify(input[k] ?? null)}`).join('&')
}

function summarizeOutput(result: ToolExecutionResult): string {
  const parts: string[] = []
  for (const item of result.output ?? []) {
    if (item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
  }
  return parts.join('|').slice(0, 200)
}

export interface ApprovalAuditOptions {
  stateDir: string
  /** 审批 UI(draft 模式人工确认);缺省走 headless 策略 */
  ui?: ApprovalUI
  /** 无 UI 时的非交互策略,默认 deny(安全优先) */
  headless?: 'deny' | 'allow'
  onLog?: ApprovalLogger
}

export interface ApprovalAudit {
  readonly extension: Extension
  readonly gate: ApprovalGate
  /** 手动补写审计条目(决策条目经 gate 自动送出,执行条目经钩子自动记录) */
  writeEntry(entry: ApprovalAuditEntry): void
}

export function createApprovalAudit(opts: ApprovalAuditOptions): ApprovalAudit {
  const onLog = opts.onLog ?? (() => {})
  const auditFile = join(opts.stateDir, 'audit.jsonl').replaceAll('\\', '/')

  function writeEntry(entry: ApprovalAuditEntry): void {
    try {
      mkdirSync(dirname(auditFile), { recursive: true })
      appendFileSync(auditFile, `${JSON.stringify(entry)}\n`, 'utf8')
    } catch (error) {
      onLog('warn', `[approval] 审计落盘失败:${String(error)}`)
    }
  }

  const gate = new ApprovalGate(
    (entry) => writeEntry(entry),
    opts.headless ?? 'deny',
    onLog,
  )
  if (opts.ui) gate.setUI(opts.ui)

  const extension: Extension = defineExtension({
    name: 'approval-audit',
    hooks: [
      hook(ToolTask, {
        afterTool(call, result) {
          writeEntry({
            time: new Date().toISOString(),
            tool: call.name,
            inputSummary: JSON.stringify(call.arguments).slice(0, 300),
            event: 'execution',
            isError: result.isError === true,
            outputSummary: summarizeOutput(result),
          })
          return undefined
        },
      }),
    ],
  })

  return { extension, gate, writeEntry }
}
