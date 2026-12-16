// durable/compaction.ts — 长会话上下文自动压缩(对齐 OpenWorker coworker/compaction.py, OPE-27)。
// 实证依据(REA on OpenWorker, 源码 person 逐字, 非反编译):
//   coworker/compaction.py:1-11 —— "When the outbound history approaches the model's context
//   limit, the older portion of the *outbound* view is replaced with (a) an LLM-written
//   structured summary and (b) mechanically extracted state — the recent turns and all user
//   messages survive. The persisted transcript is never modified; only what is sent to the
//   model." / "This module is pure functions + one dataclass; the engine owns *when* ... and
//   *with what* ... both injected here."
// 设计决策:
//   - 只压 outbound 视图:canonical/持久化 transcript 永不改动(applyToOutbound 只返回新数组);
//     摘要边界 boundary_index 指向 canonical 下标,重启后据此还原同一视图。
//   - 触发:min(threshold_pct × context_window, cap_tokens)(1M 窗口模型提前压缩,
//     质量与延迟在名义上限前就已退化);keep 预算 = 触发值 × keepRecentFraction(令牌预算,
//     不是轮数 —— 一次巨型工具循环不该吃光工作集)。
//   - 摘要器由调用方注入(provider/model 属宿主),底座只做策略;摘要失败/空摘要 →
//     回退无 LLM 的 trim 兜底(确定性机械块 + 用户消息清单仍然保留)。
//   - 机械提取零 LLM:文件写入/最近命令(+退出码)/产物/工具清单直接读 span 的 tool-call 记录,
//     零幻觉风险。
//   - 事件流 append-only 落 compaction.jsonl,重启逐行回读;半行/坏行/整文件读失败一律跳过
//     不阻断启动(对齐 draft-gate/collab-board 容错范式)。
//   - 红线(与 PK-1 审批闸门同向):压缩是宿主/引擎策略,不作 AI 自触发写工具;extension
//     仅暴露只读 compaction_status,AI 不得自行改写/清除压缩状态。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 常量(逐字对齐 compaction.py:23-42)
// ---------------------------------------------------------------------------

export const DEFAULT_THRESHOLD_PCT = 0.8
export const DEFAULT_CAP_TOKENS = 250_000
export const DEFAULT_CONTEXT_WINDOW = 128_000
export const KEEP_RECENT_FRACTION = 0.25
export const SUMMARY_MAX_TOKENS = 3_000
export const USER_MESSAGE_CLIP = 600
export const USER_MESSAGES_MAX = 40
export const TRIM_FRACTION = 0.1
const SPAN_TOOL_RESULT_CLIP = 400
const SPAN_BUDGET_CHARS = 400_000

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

/** OpenAI 风格消息(role/content/tool_calls/tool_call_id);其余字段原样保留(provider 私有)。 */
export interface CompactionMessage {
  role?: string
  content?: unknown
  tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>
  tool_call_id?: string
  [key: string]: unknown
}

export interface CompactionStateDict {
  boundary_index: number
  summary_text: string
  working_state: string
  user_messages: string[]
  user_messages_dropped: number
  created_at: number
  model_used: string
  trimmed: boolean
}

/** 一个压缩点。boundary_index 是 CANONICAL 消息清单的下标:该点之前的消息在 outbound
 *  视图中由压缩块代表,该点起原样发送。随会话持久化,重载后视图保持一致。 */
export class CompactionState {
  boundaryIndex: number
  summaryText: string
  workingState: string
  userMessages: string[]
  /** 因 _USER_MESSAGES_MAX 上限被丢弃的更早用户消息数(跨本会话全部压缩累计) */
  userMessagesDropped: number
  createdAt: number
  modelUsed: string
  /** 无摘要 trim 兜底产生的状态 */
  trimmed: boolean

  constructor(init: {
    boundaryIndex: number
    summaryText: string
    workingState: string
    userMessages?: string[]
    userMessagesDropped?: number
    createdAt?: number
    modelUsed?: string
    trimmed?: boolean
  }) {
    this.boundaryIndex = init.boundaryIndex
    this.summaryText = init.summaryText
    this.workingState = init.workingState
    this.userMessages = init.userMessages ?? []
    this.userMessagesDropped = init.userMessagesDropped ?? 0
    this.createdAt = init.createdAt ?? 0
    this.modelUsed = init.modelUsed ?? ''
    this.trimmed = init.trimmed ?? false
  }

  asDict(): CompactionStateDict {
    return {
      boundary_index: this.boundaryIndex,
      summary_text: this.summaryText,
      working_state: this.workingState,
      user_messages: [...this.userMessages],
      user_messages_dropped: this.userMessagesDropped,
      created_at: this.createdAt,
      model_used: this.modelUsed,
      trimmed: this.trimmed,
    }
  }

  static fromDict(raw: unknown): CompactionState | undefined {
    if (!isRecord(raw) || !('boundary_index' in raw)) return undefined
    const list = Array.isArray(raw.user_messages) ? raw.user_messages : []
    return new CompactionState({
      boundaryIndex: toInt(raw.boundary_index),
      summaryText: typeof raw.summary_text === 'string' ? raw.summary_text : '',
      workingState: typeof raw.working_state === 'string' ? raw.working_state : '',
      userMessages: list.map((item) => String(item)),
      userMessagesDropped: toInt(raw.user_messages_dropped),
      createdAt: toNum(raw.created_at),
      modelUsed: typeof raw.model_used === 'string' ? raw.model_used : '',
      trimmed: raw.trimmed === true,
    })
  }
}

export interface CompactionEvent {
  time: number
  kind: 'compaction.applied' | 'compaction.trimmed' | 'compaction.reset'
  sessionId: string
  /** 压缩后状态快照(reset 时为 null,便于重放:最后一条胜出) */
  state: CompactionStateDict | null
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toInt(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

function toNum(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

/** _text_of:字符串直返;数组取 text 片段、图片占位;None 空;其余 String() */
function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const parts: string[] = []
    for (const item of content) {
      if (!isRecord(item)) continue
      if (item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
      else if (item.type === 'image_url') parts.push('[image]')
    }
    return parts.join('\n')
  }
  if (content === null || content === undefined) return ''
  return String(content)
}

/** 空白折叠(Python " ".join(str(...).split())) */
function collapse(text: string): string {
  return text.split(/\s+/).filter((part) => part.length > 0).join(' ')
}

function clipTail(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

// ---------------------------------------------------------------------------
// token 数学
// ---------------------------------------------------------------------------

/** 序列化字符数/4 —— 对不上报 usage 的 provider 的兜底信号 */
export function estimateTokens(messages: CompactionMessage[]): number {
  let total = 0
  for (const msg of messages) {
    try {
      total += JSON.stringify(msg).length
    } catch {
      total += String(msg).length
    }
  }
  return Math.floor(total / 4)
}

export function triggerTokens(
  contextWindow?: number,
  opts?: { thresholdPct?: number; capTokens?: number },
): number {
  const window = contextWindow || DEFAULT_CONTEXT_WINDOW
  const pct = opts?.thresholdPct ?? DEFAULT_THRESHOLD_PCT
  const cap = opts?.capTokens ?? DEFAULT_CAP_TOKENS
  return Math.min(Math.trunc(pct * window), Math.trunc(cap))
}

export function shouldCompact(
  signal: number,
  contextWindow?: number,
  opts?: { thresholdPct?: number; capTokens?: number },
): boolean {
  return signal >= triggerTokens(contextWindow, opts)
}

// ---------------------------------------------------------------------------
// 边界选取
// ---------------------------------------------------------------------------

/** 候选边界:user 消息下标(轮次起点,首选) + assistant 下标(迭代起点,合法后缀头;
 *  tool 消息永不作后缀头) */
function turnStarts(messages: CompactionMessage[], start: number): { users: number[]; assistants: number[] } {
  const users: number[] = []
  const assistants: number[] = []
  for (let i = start; i < messages.length; i++) {
    const role = messages[i]?.role
    if (role === 'user') users.push(i)
    else if (role === 'assistant') assistants.push(i)
  }
  return { users, assistants }
}

/** 逐字尾段的 canonical 起点:最早的、后缀能塞进 keep 预算的轮次起点。优先 user 边界;
 *  最新一轮自身超预算(巨型工具循环)时退到迭代(assistant)边界。无物可摘 → undefined。 */
export function pickBoundary(
  messages: CompactionMessage[],
  opts: { keepTokens: number },
): number | undefined {
  const start = messages.length > 0 && messages[0]?.role === 'system' ? 1 : 0
  const { users, assistants } = turnStarts(messages, start)

  const fit = (candidates: number[]): number | undefined => {
    for (const i of candidates) {
      if (estimateTokens(messages.slice(i)) <= opts.keepTokens) return i
    }
    return undefined
  }

  let boundary = fit(users)
  if (boundary === undefined && users.length > 0) {
    // 最新 user 轮自身就超预算 —— 在该轮内部按迭代边界切,至少留下最近一步 assistant
    const inside = assistants.filter((i) => i > users[users.length - 1]!)
    boundary = fit(inside)
    if (boundary === undefined) boundary = inside.length > 0 ? inside[inside.length - 1] : users[users.length - 1]
  }
  if (boundary === undefined) {
    // 对齐 Python 的 `_fit(assistants) or (assistants[-1] if assistants else None)`:
    // 0 属 falsy,会落到最后一个 assistant 下标
    const fitA = fit(assistants)
    boundary = fitA !== undefined && fitA !== 0 ? fitA : assistants.length > 0 ? assistants[assistants.length - 1] : undefined
  }
  // 边界在(或早于)首条真实消息 → 无可摘要
  if (boundary === undefined || boundary <= start) return undefined
  return boundary
}

// ---------------------------------------------------------------------------
// 机械提取(零 LLM —— 零幻觉风险)
// ---------------------------------------------------------------------------

const WRITE_HINTS = ['write', 'edit', 'append', 'save', 'create', 'patch'] as const
const ARTIFACT_HINTS = ['artifact', 'publish', 'deploy'] as const

function hasHint(name: string, hints: readonly string[]): boolean {
  return hints.some((hint) => name.includes(hint))
}

/** span 内每个 tool call 的 (name, args, resultContent),按序 */
function iterToolCalls(
  span: CompactionMessage[],
): Array<{ name: string; args: Record<string, unknown>; result: unknown }> {
  const results = new Map<string, unknown>()
  for (const msg of span) {
    if (msg?.role !== 'tool') continue
    if (typeof msg.tool_call_id === 'string') results.set(msg.tool_call_id, msg.content)
  }
  const out: Array<{ name: string; args: Record<string, unknown>; result: unknown }> = []
  for (const msg of span) {
    if (msg?.role !== 'assistant') continue
    for (const tc of msg.tool_calls ?? []) {
      const fn = isRecord(tc?.function) ? tc.function : {}
      let args: Record<string, unknown> = {}
      const rawArgs = fn.arguments
      if (typeof rawArgs === 'string' && rawArgs.length > 0) {
        try {
          const parsed: unknown = JSON.parse(rawArgs)
          if (isRecord(parsed)) args = parsed
        } catch {
          args = {}
        }
      }
      out.push({
        name: typeof fn.name === 'string' ? fn.name : '',
        args,
        result: typeof tc?.id === 'string' ? results.get(tc.id) : undefined,
      })
    }
  }
  return out
}

/** 工具结果状态:error / ok / exit N(非 JSON 或非 dict 一律空串) */
function resultStatus(result: unknown): string {
  if (typeof result !== 'string') return ''
  let parsed: unknown
  try {
    parsed = JSON.parse(result)
  } catch {
    return ''
  }
  if (!isRecord(parsed)) return ''
  if (parsed.error) return 'error'
  if ('exit_code' in parsed) {
    const code = parsed.exit_code
    return code === 0 || code === '0' ? 'ok' : `exit ${String(code)}`
  }
  return ''
}

/** 最近优先去重(达上限即停) */
function dedupeRecentFirst(items: string[], limit: number): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!
    if (seen.has(item)) continue
    seen.add(item)
    out.push(item)
    if (out.length >= limit) break
  }
  return out
}

/** 追加到摘要后的机械块:文件写入、最近命令(+退出码)、产物、工具清单 */
export function extractWorkingState(span: CompactionMessage[]): string {
  const files: string[] = []
  const commands: string[] = []
  const artifacts: string[] = []
  const tools: string[] = []

  for (const { name, args, result } of iterToolCalls(span)) {
    if (name && !tools.includes(name)) tools.push(name)
    const lowered = name.toLowerCase()
    const rawPath = args.path ?? args.file_path
    const path = typeof rawPath === 'string' ? rawPath : ''
    if (path.length > 0 && hasHint(lowered, WRITE_HINTS)) files.push(path)

    if (lowered === 'run_shell' && typeof args.command === 'string' && args.command.length > 0) {
      const line = clipTail(collapse(args.command), 160)
      const status = resultStatus(result)
      commands.push(status ? `${line}  [${status}]` : line)
    }

    if (hasHint(lowered, ARTIFACT_HINTS)) {
      const raw = args.url ?? args.path ?? args.title
      if (typeof raw === 'string' && raw.length > 0) artifacts.push(raw)
    }
  }

  const lines: string[] = ['## Working state (extracted mechanically from tool records)']
  const written = dedupeRecentFirst(files, 20)
  if (written.length > 0) {
    lines.push('Files written/edited (most recent first):')
    lines.push(...written.map((p) => `- ${p}`))
  }
  const recentCmds = commands.slice(-10)
  if (recentCmds.length > 0) {
    lines.push('Recent shell commands:')
    lines.push(...recentCmds.map((c) => `- ${c}`))
  }
  const made = dedupeRecentFirst(artifacts, 10)
  if (made.length > 0) {
    lines.push('Artifacts produced:')
    lines.push(...made.map((a) => `- ${a}`))
  }
  if (tools.length > 0) lines.push(`Tools used in the summarized span: ${[...tools].sort().join(', ')}`)

  return lines.length > 1 ? lines.join('\n') : ''
}

/** 压缩块中机械保留的用户消息(去粘贴大块,逐条裁剪) */
export function extractUserMessages(span: CompactionMessage[], clip = USER_MESSAGE_CLIP): string[] {
  const out: string[] = []
  for (const msg of span) {
    if (msg?.role !== 'user') continue
    const text = collapse(textOf(msg.content))
    if (text.length === 0) continue
    out.push(clipTail(text, clip))
  }
  return out
}

/** 用户消息清单封顶到最新 N 条,被丢弃数累加(其意图已在摘要中) */
export function capUserMessages(
  messages: string[],
  opts?: { priorDropped?: number; limit?: number },
): { messages: string[]; dropped: number } {
  const priorDropped = opts?.priorDropped ?? 0
  const limit = opts?.limit ?? USER_MESSAGES_MAX
  if (messages.length <= limit) return { messages, dropped: priorDropped }
  return {
    messages: messages.slice(messages.length - limit),
    dropped: priorDropped + (messages.length - limit),
  }
}

// ---------------------------------------------------------------------------
// 摘要器提示词(逐字对齐 compaction.py:312-334)
// ---------------------------------------------------------------------------

export const SUMMARY_SYSTEM_PROMPT = `You are compacting an AI coworker's session history so the coworker can continue working in a smaller context. Write a structured summary of the conversation below. It is the coworker's ONLY memory of these turns, so preserve everything load-bearing.

Produce ALL of the following sections, in this order, each as a markdown heading:

1. **Primary request and intent** — what the user is trying to get done, in their terms, including standing constraints stated at any point (e.g. "never send without my approval"). Constraints outlive the turns they were stated in.
2. **Key concepts and decisions** — domain facts, technical choices, and rationale established so far. Include the WHY, not just the what — a decision without its reason gets relitigated.
3. **Artifacts and files** — every file/deliverable created, modified, or read that still matters: path, its role, and a short excerpt of load-bearing content only.
4. **Errors and fixes** — problems hit and how they were resolved, including user corrections ("no, do it this way") — those are feedback with lasting force.
5. **All user messages** — a chronological list of every user message (trimmed of pasted bulk). This is the intent audit-trail.
6. **Pending tasks** — explicitly incomplete items, promised follow-ups, things the user said "later" about.
7. **Current work** — precisely what was in progress at this point: which step, which file, what state.
8. **Next step** — the immediate next action, justified by the user's request.

Rules:
- Do NOT carry full file contents as truth. Note THAT a file was read/edited; the coworker re-reads if it needs the content again. Stale memory of a file is worse than no memory.
- Be concrete: paths, names, commands, ids — not vague references.
- Output only the summary sections, no preamble.`

export const CONTINUATION_CONTRACT =
  'Continue where you left off: pick up the current work and next step exactly as described. ' +
  'Do not re-ask answered questions, do not recap, do not mention that the context was compacted. ' +
  'If you need the contents of a file noted above, re-read it.'

/** span 渲染:system/notice 跳过;tool 结果裁剪 400;assistant 工具调用参数裁剪 200;
 *  超总预算 → 切掉最旧部分并标注 */
export function renderSpan(span: CompactionMessage[], opts?: { budgetChars?: number }): string {
  const budget = opts?.budgetChars ?? SPAN_BUDGET_CHARS
  const lines: string[] = []
  for (const msg of span) {
    const role = msg?.role
    if (role === 'system' || role === 'notice') continue
    if (role === 'tool') {
      lines.push(`[tool result] ${clipTail(collapse(textOf(msg.content)), SPAN_TOOL_RESULT_CLIP)}`)
    } else if (role === 'assistant') {
      for (const tc of msg.tool_calls ?? []) {
        const fn = isRecord(tc?.function) ? tc.function : {}
        const name = typeof fn.name === 'string' ? fn.name : ''
        const argsText = typeof fn.arguments === 'string' ? fn.arguments : ''
        lines.push(`[assistant → ${name}] ${clipTail(collapse(argsText), 200)}`)
      }
      const text = textOf(msg.content)
      if (text.length > 0) lines.push(`[assistant] ${text}`)
    } else if (role === 'user') {
      lines.push(`[user] ${textOf(msg.content)}`)
    }
  }
  const rendered = lines.join('\n')
  if (rendered.length > budget) return `(…oldest turns elided…)\n${rendered.slice(rendered.length - budget)}`
  return rendered
}

/** 摘要器消息:有 prior 时把旧摘要折叠进新 span */
export function summarizerMessages(span: CompactionMessage[], priorSummary = ''): CompactionMessage[] {
  const body = renderSpan(span)
  const content =
    priorSummary.length > 0
      ? `[previous compaction summary — fold its still-relevant content into the new summary]\n${priorSummary}\n\n[conversation since]\n${body}`
      : body
  return [
    { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
    { role: 'user', content },
  ]
}

/** 注入的摘要器:把 span 变成结构化摘要(provider/model 由宿主决定) */
export type SpanSummarizer = (
  span: CompactionMessage[],
  priorSummary: string,
) => Promise<string> | string

/** 一次摘要往返;空摘要视为失败(失败策略由调用方决定:重试/trim) */
export async function summarizeSpan(
  summarizer: SpanSummarizer,
  span: CompactionMessage[],
  priorSummary = '',
): Promise<string> {
  const text = String((await summarizer(span, priorSummary)) ?? '').trim()
  if (text.length === 0) throw new Error('summarizer returned an empty summary')
  return text
}

// ---------------------------------------------------------------------------
// 构建 + 应用
// ---------------------------------------------------------------------------

/** 把边界之前的全部内容摘要为新状态;重复压缩时旧摘要打头。无物可摘 → undefined;
 *  摘要器失败 → 抛错(调用方套 trim 兜底) */
export async function buildState(
  messages: CompactionMessage[],
  opts: {
    summarizer: SpanSummarizer
    keepTokens: number
    prior?: CompactionState
    now?: number
    model?: string
  },
): Promise<CompactionState | undefined> {
  const boundary = pickBoundary(messages, { keepTokens: opts.keepTokens })
  if (boundary === undefined) return undefined
  if (opts.prior !== undefined && boundary <= opts.prior.boundaryIndex) return undefined

  const spanStart = opts.prior?.boundaryIndex ?? 0
  const span = messages.slice(spanStart, boundary)
  const priorUsers = opts.prior ? [...opts.prior.userMessages] : []
  const summary = await summarizeSpan(opts.summarizer, span, opts.prior?.summaryText ?? '')
  const capped = capUserMessages(priorUsers.concat(extractUserMessages(span)), {
    priorDropped: opts.prior?.userMessagesDropped ?? 0,
  })
  return new CompactionState({
    boundaryIndex: boundary,
    summaryText: summary,
    workingState: extractWorkingState(span),
    userMessages: capped.messages,
    userMessagesDropped: capped.dropped,
    createdAt: opts.now ?? Date.now() / 1000,
    modelUsed: opts.model ?? '',
  })
}

/** 无 LLM 兜底:把边界推进约 fraction 个消息。无摘要 —— 但机械块与用户消息清单免费,
 *  模型仍拿到确定性状态 */
export function trimState(
  messages: CompactionMessage[],
  opts?: { prior?: CompactionState; fraction?: number; now?: number },
): CompactionState | undefined {
  const prior = opts?.prior
  const fraction = opts?.fraction ?? TRIM_FRACTION
  const start = prior?.boundaryIndex ?? 0
  const remaining = messages.length - start
  if (remaining <= 2) return undefined
  const step = Math.max(1, Math.trunc(remaining * fraction))
  const target = start + step
  // 落在 target 起首个合法后缀头(user|assistant),绝不停在 tool 消息上
  let boundary: number | undefined
  for (let i = target; i < messages.length; i++) {
    const role = messages[i]?.role
    if (role === 'user' || role === 'assistant') {
      boundary = i
      break
    }
  }
  if (boundary === undefined || boundary <= start || boundary >= messages.length) return undefined

  const span = messages.slice(start, boundary)
  const priorUsers = prior ? [...prior.userMessages] : []
  const summary =
    (prior && prior.summaryText ? `${prior.summaryText}\n\n` : '') +
    '(Older turns were trimmed to fit the context window; no summary is available for them. ' +
    'Re-read files and re-run commands if earlier results are needed.)'
  const capped = capUserMessages(priorUsers.concat(extractUserMessages(span)), {
    priorDropped: prior?.userMessagesDropped ?? 0,
  })
  return new CompactionState({
    boundaryIndex: boundary,
    summaryText: summary,
    workingState: extractWorkingState(span),
    userMessages: capped.messages,
    userMessagesDropped: capped.dropped,
    createdAt: opts?.now ?? Date.now() / 1000,
    modelUsed: '',
    trimmed: true,
  })
}

/** 代边界之前全部内容的单条 outbound 消息 */
export function compactedBlock(state: CompactionState): string {
  const parts: string[] = [
    '<compacted-history>',
    'Earlier turns of this session were compacted. The summary below is your memory of them.',
    '',
    state.summaryText,
  ]
  if (state.workingState) parts.push('', state.workingState)
  if (state.userMessages.length > 0) {
    parts.push('', '## User messages in the compacted span (verbatim, chronological)')
    if (state.userMessagesDropped > 0) {
      parts.push(
        `(${state.userMessagesDropped} earlier user messages omitted — their intent is covered by the summary above)`,
      )
    }
    parts.push(...state.userMessages.map((u) => `- ${u}`))
  }
  parts.push('', CONTINUATION_CONTRACT, '</compacted-history>')
  return parts.join('\n')
}

/** outbound 视图:[system?] + 压缩块(作 user 消息) + 逐字尾段。canonical 历史不动;
 *  摘要 span 内 provider 私有附属字段随 span 一起消失(重放链在压缩点后合法重启)。
 *  状态缺失/过期 → 原样返回 */
export function applyToOutbound(
  messages: CompactionMessage[],
  state: CompactionState | undefined,
): CompactionMessage[] {
  if (!state) return messages
  const boundary = state.boundaryIndex
  if (boundary <= 0 || boundary >= messages.length) return messages
  const head: CompactionMessage[] = []
  if (messages.length > 0 && messages[0]?.role === 'system') head.push(messages[0]!)
  head.push({ role: 'user', content: compactedBlock(state) })
  return head.concat(messages.slice(boundary))
}

// ---------------------------------------------------------------------------
// 上下文超限检测
// ---------------------------------------------------------------------------

const OVERFLOW_MARKERS = [
  'context_length_exceeded',
  'maximum context length',
  'context window',
  'prompt is too long',
  'input is too long',
  'too many tokens',
  'input length and `max_tokens` exceed',
  'exceeds the maximum number of tokens',
] as const

/** 主模型直接抛出的上下文超限 400(压缩预估失准,如估算路径)—— 路由进压缩策略而非上抛 */
export function isContextOverflow(error: unknown): boolean {
  const text = String(error instanceof Error ? error.message : error).toLowerCase()
  return OVERFLOW_MARKERS.some((marker) => text.includes(marker))
}

// ---------------------------------------------------------------------------
// 有状态服务(事件流持久化 + 重启回读 + 只读工具面)
// ---------------------------------------------------------------------------

export interface CompactionOptions {
  stateDir: string
  /** 事件回调(每次落盘后触发;SSE 桥接用),抛错不影响主流程 */
  onEvent?: (event: CompactionEvent) => void
  /** 摘要器(宿主注入 provider/model);缺省 → 仅 trim 兜底 */
  summarizer?: SpanSummarizer
  thresholdPct?: number
  capTokens?: number
  contextWindow?: number
  keepRecentFraction?: number
}

export interface CompactionPlanResult {
  /** 实际生效状态(applied 或 trimmed);未触发/无可压缩 → undefined */
  state?: CompactionState
  /** 是否走了无摘要 trim 兜底 */
  trimmed: boolean
  /** 摘要器失败原因(降级为 trim 时记录,便于告警) */
  summaryError?: string
  /** 触发时的估算令牌数 */
  signal: number
}

export interface Compaction {
  /** 当前压缩状态(读) */
  state(sessionId: string): CompactionState | undefined
  /** 触发阈值(令牌) */
  trigger(contextWindow?: number): number
  /** 逐字保留预算(令牌) */
  keepTokens(contextWindow?: number): number
  /** 是否应压缩(估算信号 ≥ 阈值) */
  shouldCompact(messages: CompactionMessage[], contextWindow?: number): boolean
  /** 执行压缩:摘要优先,失败/缺摘要器回退 trim;未触发且非 force → 不动作 */
  compact(
    sessionId: string,
    messages: CompactionMessage[],
    opts?: { contextWindow?: number; force?: boolean },
  ): Promise<CompactionPlanResult>
  /** outbound 视图(幂等;canonical 不动) */
  outbound(sessionId: string, messages: CompactionMessage[]): CompactionMessage[]
  /** 宿主/UI 清除压缩状态(AI 不可调用) */
  reset(sessionId: string): void
  /** 超限检测透出 */
  isOverflow(error: unknown): boolean
  /** 模型工具集:仅只读 compaction_status(AI 不得自触发压缩) */
  readonly extension: Extension
}

export function createCompaction(opts: CompactionOptions): Compaction {
  const file = join(opts.stateDir, 'compaction.jsonl').replaceAll('\\', '/')
  const thresholdOpts = {
    ...(opts.thresholdPct !== undefined ? { thresholdPct: opts.thresholdPct } : {}),
    ...(opts.capTokens !== undefined ? { capTokens: opts.capTokens } : {}),
  }
  const defaultWindow = opts.contextWindow
  const keepRecentFraction = opts.keepRecentFraction ?? KEEP_RECENT_FRACTION

  const states = new Map<string, CompactionState>()

  function append(event: CompactionEvent): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存状态(对齐 draft-gate/collab-board 容错)
    }
  }

  function emit(event: CompactionEvent): void {
    append(event)
    try {
      opts.onEvent?.(event)
    } catch {
      // SSE 桥接失败不阻断主流程(fail open)
    }
  }

  function trigger(contextWindow?: number): number {
    return triggerTokens(contextWindow ?? defaultWindow, thresholdOpts)
  }

  function keepTokens(contextWindow?: number): number {
    return Math.floor(trigger(contextWindow) * keepRecentFraction)
  }

  // -- 重启回读:最后一条胜出(reset 落 null) --
  if (existsSync(file)) {
    try {
      const lines = readFileSync(file, 'utf8').split('\n')
      for (const line of lines) {
        if (line.trim().length === 0) continue
        try {
          const raw: unknown = JSON.parse(line)
          if (!isRecord(raw)) continue
          const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId : ''
          if (!sessionId) continue
          if (raw.kind === 'compaction.reset' || raw.state === null) {
            states.delete(sessionId)
            continue
          }
          const restored = CompactionState.fromDict(raw.state)
          if (restored) states.set(sessionId, restored)
        } catch {
          // 半行/坏行跳过
        }
      }
    } catch {
      // 整文件读失败按空启动
    }
  }

  async function compact(
    sessionId: string,
    messages: CompactionMessage[],
    compactOpts?: { contextWindow?: number; force?: boolean },
  ): Promise<CompactionPlanResult> {
    const signal = estimateTokens(messages)
    if (!compactOpts?.force && !shouldCompact(signal, compactOpts?.contextWindow ?? defaultWindow, thresholdOpts)) {
      return { trimmed: false, signal }
    }
    const prior = states.get(sessionId)
    const keep = keepTokens(compactOpts?.contextWindow)

    if (opts.summarizer) {
      try {
        const state = await buildState(messages, {
          summarizer: opts.summarizer,
          keepTokens: keep,
          ...(prior ? { prior } : {}),
        })
        if (state) {
          states.set(sessionId, state)
          emit({ time: state.createdAt, kind: 'compaction.applied', sessionId, state: state.asDict() })
          return { state, trimmed: false, signal }
        }
      } catch (error) {
        // 摘要失败 → 降级 trim(策略由底座兜底,不阻断主流程)
        const summaryError = error instanceof Error ? error.message : String(error)
        const fallback = trimState(messages, { ...(prior ? { prior } : {}) })
        if (fallback) {
          states.set(sessionId, fallback)
          emit({ time: fallback.createdAt, kind: 'compaction.trimmed', sessionId, state: fallback.asDict() })
        }
        return { ...(fallback ? { state: fallback } : {}), trimmed: true, summaryError, signal }
      }
    }

    const trimmed = trimState(messages, { ...(prior ? { prior } : {}) })
    if (trimmed) {
      states.set(sessionId, trimmed)
      emit({ time: trimmed.createdAt, kind: 'compaction.trimmed', sessionId, state: trimmed.asDict() })
    }
    return { ...(trimmed ? { state: trimmed } : {}), trimmed: true, signal }
  }

  function reset(sessionId: string): void {
    states.delete(sessionId)
    emit({ time: Date.now() / 1000, kind: 'compaction.reset', sessionId, state: null })
  }

  const statusTool = defineTool({
    name: 'compaction_status',
    description:
      '查看会话上下文压缩状态(只读):是否已压缩、压缩边界、摘要长度、机械状态长度、' +
      '被省略的用户消息数。压缩由宿主/引擎自动执行,模型不可触发或清除。',
    parameters: Type.Object({
      sessionId: Type.String({ description: '会话标识' }),
    }),
    async execute(args: { sessionId: string }) {
      const sessionId = typeof args?.sessionId === 'string' ? args.sessionId.trim() : ''
      if (sessionId.length === 0) {
        return { output: [{ type: 'text', text: '缺少会话标识(sessionId)' }] }
      }
      const state = states.get(sessionId)
      if (!state) {
        return {
          output: [
            { type: 'text', text: `会话 ${sessionId} 尚未压缩(上下文仍在阈值内,或本会话过短)。` },
          ],
        }
      }
      const lines = [
        `会话 ${sessionId} 已完成上下文压缩${state.trimmed ? '(无摘要 trim 兜底)' : ''}。`,
        `- 压缩边界(canonical 下标): ${state.boundaryIndex}`,
        `- 摘要长度: ${state.summaryText.length} 字符`,
        `- 机械状态长度: ${state.workingState.length} 字符`,
        `- 保留用户消息: ${state.userMessages.length} 条` +
          (state.userMessagesDropped > 0 ? `(另省略 ${state.userMessagesDropped} 条)` : ''),
        ...(state.modelUsed ? [`- 摘要模型: ${state.modelUsed}`] : []),
      ]
      return { output: [{ type: 'text', text: lines.join('\n') }] }
    },
  })

  const extension = defineExtension({ name: 'compaction', tools: [statusTool] })

  return {
    state: (sessionId) => states.get(sessionId),
    trigger,
    keepTokens,
    shouldCompact: (messages, contextWindow) =>
      shouldCompact(estimateTokens(messages), contextWindow ?? defaultWindow, thresholdOpts),
    compact,
    outbound: (sessionId, messages) => applyToOutbound(messages, states.get(sessionId)),
    reset,
    isOverflow: isContextOverflow,
    extension,
  }
}
