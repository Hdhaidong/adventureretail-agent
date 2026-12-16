// 分层:core(会话引擎)—— 对标 codex-rs 的 codex-core crate(Session/Turn)。
// 依赖方向:向下依赖 rollout/context(protocol 层 types.ts),禁止依赖宿主。
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { ContextTracker, type ContextItem } from './context.ts'
import { RolloutLog } from './rollout.ts'
import type { Logger } from '../types.ts'

export interface TurnSummary {
  id: string
  status: 'completed' | 'failed' | 'cancelled'
  input: unknown
  output?: unknown
  error?: string
  steps: number
  startedAt: string
  endedAt: string
  durationMs: number
}

export interface TurnContext {
  readonly sessionId: string
  readonly turnId: string
  readonly input: unknown
  readonly signal: AbortSignal
  /** 记录回合内步骤:进 rollout + turn/step 事件(工具调用轨迹、中间产物) */
  step(type: string, payload?: unknown): void
}

export interface SessionMeta {
  id: string
  createdAt: string
  turns: number
  lastTurnAt: string | null
  lastStatus: string | null
}

function shortId(): string {
  return randomUUID().slice(0, 8)
}

function stringify(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

/** 默认折叠摘要:条数 + token 量 + 每条前 40 字 gist,足够审计与续聊定位 */
function defaultSummarizer(dropped: ContextItem[]): string {
  const tokens = dropped.reduce((sum, item) => sum + item.tokens, 0)
  const gist = dropped.map((item) => `${item.role}:${item.text.slice(0, 40).replace(/\s+/g, ' ')}`).join(' | ')
  return `【上下文折叠】已折叠 ${dropped.length} 条较早记录(约 ${tokens} tokens):${gist.slice(0, 400)}`
}

/**
 * 会话(吸收 codex-rs 的 Session/Turn 模型,压平为两层):
 *  - 一个 Session = 一段可持续的交互(一位客户的往来、一次长期任务);
 *  - 一个 Turn = 一回合原子交互:输入 → 若干步骤 → 输出/失败;
 *  - 回合串行(同一会话同时只允许一个回合,与调度防重叠同一哲学);
 *  - 每回合的 started/step/finished 全量落 rollout,输入输出自动进上下文,
 *    超预算自动折叠 —— 调用方完全不必关心持久化与预算管理。
 */
export class Session {
  private turns: TurnSummary[] = []
  private activeTurn: string | null = null
  /** 创建时间;resume 重建时取滚存日志里 session/created 的原始时刻 */
  createdAt: string

  constructor(
    readonly id: string,
    readonly rollout: RolloutLog,
    readonly context: ContextTracker,
    private readonly hooks: {
      logger: Logger
      onEvent: (type: string, payload: unknown) => void
      summarizer: (dropped: ContextItem[]) => string
    },
    createdAt?: string,
  ) {
    this.createdAt = createdAt ?? new Date().toISOString()
  }

  turnSummaries(): readonly TurnSummary[] {
    return this.turns
  }

  meta(): SessionMeta {
    const last = this.turns[this.turns.length - 1]
    return {
      id: this.id,
      createdAt: this.createdAt,
      turns: this.turns.length,
      lastTurnAt: last?.endedAt ?? null,
      lastStatus: last?.status ?? null,
    }
  }

  /** 重建(仅供 resume):从 rollout 已有条目恢复回合元数据与上下文 */
  rebuildFromRollout(): void {
    let started: { id: string; input: unknown; at: string; steps: number } | null = null
    for (const entry of this.rollout.load()) {
      if (entry.type === 'session/created') {
        this.createdAt = entry.time
        continue
      }
      if (entry.type === 'turn/started') {
        const payload = entry.payload as { turnId: string; input: unknown }
        started = { id: payload.turnId, input: payload.input, at: entry.time, steps: 0 }
        this.context.push({ role: 'user', text: stringify(payload.input) })
        continue
      }
      if (entry.type === 'turn/step' && started) {
        started.steps++
        continue
      }
      if (entry.type === 'turn/finished' && started) {
        const payload = entry.payload as TurnSummary
        this.turns.push(payload)
        if (payload.status === 'completed' && payload.output !== undefined) {
          this.context.push({ role: 'assistant', text: stringify(payload.output) })
        }
        started = null
      }
    }
    this.maybeCompact()
  }

  async turn<T>(input: unknown, handler: (turn: TurnContext) => Promise<T>, opts: { signal?: AbortSignal } = {}): Promise<T> {
    if (this.activeTurn) throw new Error(`会话「${this.id}」上一回合「${this.activeTurn}」仍在进行,拒绝并发回合`)
    const turnId = shortId()
    this.activeTurn = turnId
    const startedMs = Date.now()
    const startedAt = new Date().toISOString()
    let steps = 0
    const ctx: TurnContext = {
      sessionId: this.id,
      turnId,
      input,
      signal: opts.signal ?? new AbortController().signal,
      step: (type: string, payload?: unknown) => {
        steps++
        this.rollout.append('turn/step', { sessionId: this.id, turnId, type, payload: payload ?? null })
        this.hooks.onEvent('turn/step', { sessionId: this.id, turnId, type })
      },
    }
    this.rollout.append('turn/started', { sessionId: this.id, turnId, input })
    this.hooks.onEvent('turn/started', { sessionId: this.id, turnId, input: stringify(input).slice(0, 200) })
    this.context.push({ role: 'user', text: stringify(input) })
    this.maybeCompact()
    try {
      const output = await handler(ctx)
      const summary: TurnSummary = {
        id: turnId,
        status: 'completed',
        input,
        output,
        steps,
        startedAt,
        endedAt: new Date().toISOString(),
        durationMs: Date.now() - startedMs,
      }
      this.finishTurn(summary)
      this.context.push({ role: 'assistant', text: stringify(output) })
      this.maybeCompact()
      return output
    } catch (error) {
      const aborted = opts.signal?.aborted === true || (error as { name?: string })?.name === 'AbortError'
      const summary: TurnSummary = {
        id: turnId,
        status: aborted ? 'cancelled' : 'failed',
        input,
        error: String(error),
        steps,
        startedAt,
        endedAt: new Date().toISOString(),
        durationMs: Date.now() - startedMs,
      }
      this.finishTurn(summary)
      throw error
    }
  }

  private finishTurn(summary: TurnSummary): void {
    this.turns.push(summary)
    this.activeTurn = null
    this.rollout.append('turn/finished', summary)
    this.hooks.onEvent('turn/finished', {
      sessionId: this.id,
      turnId: summary.id,
      status: summary.status,
      steps: summary.steps,
      durationMs: summary.durationMs,
    })
  }

  private maybeCompact(): void {
    if (!this.context.overBudget()) return
    const result = this.context.compact(this.hooks.summarizer)
    if (result) this.hooks.logger('info', `会话「${this.id}」上下文折叠:${result.tokensBefore} → ${result.tokensAfter} tokens`)
  }
}

/**
 * 会话管理器:创建 / 查询 / 恢复。
 * 恢复(resume)是吸收 Codex 的关键能力 —— 会话状态不单独持久化,
 * 进程重启后凭 rollout 日志重放重建(回合元数据 + 上下文),续写无缝。
 */
export class SessionManager {
  private sessions = new Map<string, Session>()

  constructor(
    private readonly opts: {
      stateDir: string
      logger: Logger
      onEvent: (type: string, payload: unknown) => void
      contextBudgetTokens?: number
      compactSummarizer?: (dropped: ContextItem[]) => string
    },
  ) {}

  private get sessionsDir(): string {
    return join(this.opts.stateDir, 'sessions')
  }

  create(id?: string): Session {
    const sessionId = id ?? shortId()
    if (this.sessions.has(sessionId)) throw new Error(`会话「${sessionId}」已存在`)
    const file = join(this.sessionsDir, sessionId, 'rollout.jsonl').replaceAll('\\', '/')
    if (existsSync(file)) throw new Error(`会话「${sessionId}」的滚存日志已存在,请用 resume 恢复而非重建`)
    const session = this.makeSession(sessionId, file)
    session.rollout.append('session/created', { id: sessionId, at: session.createdAt })
    this.sessions.set(sessionId, session)
    this.opts.onEvent('session/created', { id: sessionId })
    return session
  }

  get(id: string): Session | undefined {
    return this.sessions.get(id)
  }

  /** 恢复会话:内存命中直接返回;否则从磁盘 rollout 重放重建 */
  resume(id: string): Session {
    const existing = this.sessions.get(id)
    if (existing) return existing
    const file = join(this.sessionsDir, id, 'rollout.jsonl').replaceAll('\\', '/')
    if (!existsSync(file)) throw new Error(`未知会话「${id}」,无滚存日志可恢复`)
    const session = this.makeSession(id, file)
    session.rebuildFromRollout()
    this.sessions.set(id, session)
    this.opts.onEvent('session/resumed', { id, turns: session.meta().turns })
    this.opts.logger('info', `会话「${id}」已从滚存日志恢复(${session.meta().turns} 个回合)`)
    return session
  }

  /** 会话清单:内存活跃会话 + 磁盘上存在滚存的全部会话 */
  list(): SessionMeta[] {
    const metas = new Map<string, SessionMeta>()
    if (existsSync(this.sessionsDir)) {
      for (const dir of readdirSync(this.sessionsDir, { withFileTypes: true })) {
        if (!dir.isDirectory()) continue
        const file = join(this.sessionsDir, dir.name, 'rollout.jsonl')
        if (!existsSync(file)) continue
        metas.set(dir.name, this.metaFromFile(dir.name, file))
      }
    }
    for (const session of this.sessions.values()) metas.set(session.id, session.meta())
    return [...metas.values()].sort((a, b) => (a.lastTurnAt ?? a.createdAt).localeCompare(b.lastTurnAt ?? b.createdAt))
  }

  private metaFromFile(id: string, file: string): SessionMeta {
    const log = new RolloutLog(file)
    let createdAt = new Date().toISOString()
    let turns = 0
    let lastTurnAt: string | null = null
    let lastStatus: string | null = null
    for (const entry of log.load()) {
      if (entry.type === 'session/created') createdAt = entry.time
      if (entry.type === 'turn/finished') {
        turns++
        lastTurnAt = entry.time
        lastStatus = (entry.payload as TurnSummary).status
      }
    }
    return { id, createdAt, turns, lastTurnAt, lastStatus }
  }

  private makeSession(id: string, file: string): Session {
    const summarizer = this.opts.compactSummarizer ?? defaultSummarizer
    return new Session(
      id,
      new RolloutLog(file),
      new ContextTracker({
        budgetTokens: this.opts.contextBudgetTokens ?? 32_000,
        onEvent: (type, payload) => this.opts.onEvent(type, payload),
      }),
      { logger: this.opts.logger, onEvent: this.opts.onEvent, summarizer },
    )
  }
}
