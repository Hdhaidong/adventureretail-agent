// 分层:core(会话引擎)—— 对标 codex-rs 的 codex-core crate(ContextManager)。
// 零依赖纯类:不 import 任何内核模块,可独立测试。
export type ContextRole = 'system' | 'user' | 'assistant' | 'tool'

export interface ContextItem {
  role: ContextRole
  text: string
  tokens: number
  /** 受保护项不参与折叠(系统提示、关键事实),吸收 Codex protected history 语义 */
  protected?: boolean
  at: number
}

export interface CompactionResult {
  dropped: ContextItem[]
  summaryText: string
  tokensBefore: number
  tokensAfter: number
}

/**
 * token 估算:chars/4 启发式(Codex 用真实 tokenizer;微内核零依赖,
 * 英文略高估、中文略低估,作为预算闸门足够保守)。
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

/**
 * 上下文追踪器(吸收 codex-rs ContextManager 的预算与 compact 机制):
 *  - push 记录会话内容项,自动估算 token;
 *  - overBudget 判断是否越过预算;
 *  - compact 把最旧的一批非保护项折叠成一条摘要 —— 摘要项本身不设保护,
 *    下一次折叠时可被再次折叠进新摘要,连续 compact 自然合并,
 *    不会累积出多条摘要(吸收 Codex「单摘要锚点」的行为)。
 * 折叠目标是预算的 60%:留出余量,避免每次 push 都触发折叠。
 */
export class ContextTracker {
  private items: ContextItem[] = []
  private seq = 0

  constructor(
    private readonly opts: {
      budgetTokens: number
      onEvent?: (type: string, payload: unknown) => void
    },
  ) {}

  push(item: { role: ContextRole; text: string; protected?: boolean }): ContextItem {
    const full: ContextItem = {
      role: item.role,
      text: item.text,
      tokens: estimateTokens(item.text),
      protected: item.protected,
      at: ++this.seq,
    }
    this.items.push(full)
    return full
  }

  list(): readonly ContextItem[] {
    return this.items
  }

  tokensUsed(): number {
    return this.items.reduce((sum, item) => sum + item.tokens, 0)
  }

  overBudget(): boolean {
    // 预算按硬上限语义:用满即超,触发折叠(保守闸门)
    return this.tokensUsed() >= this.opts.budgetTokens
  }

  /** 折叠:丢最旧的非保护项直到回到目标线,原位插入摘要;无项可丢时返回 null */
  compact(summarizer: (dropped: ContextItem[]) => string): CompactionResult | null {
    if (!this.overBudget()) return null
    const target = Math.floor(this.opts.budgetTokens * 0.6)
    const tokensBefore = this.tokensUsed()
    const dropped: ContextItem[] = []
    let insertAt = -1
    while (this.tokensUsed() > target) {
      const index = this.items.findIndex((item) => !item.protected)
      if (index < 0) break
      if (insertAt < 0) insertAt = index
      dropped.push(this.items[index])
      this.items.splice(index, 1)
    }
    if (dropped.length === 0) return null
    const summaryText = summarizer(dropped)
    const summary: ContextItem = {
      role: 'system',
      text: summaryText,
      tokens: estimateTokens(summaryText),
      at: dropped[0].at,
    }
    this.items.splice(Math.max(insertAt, 0), 0, summary)
    const tokensAfter = this.tokensUsed()
    const result: CompactionResult = {
      dropped,
      summaryText,
      tokensBefore,
      tokensAfter,
    }
    try {
      this.opts.onEvent?.('context/compacted', {
        dropped: dropped.length,
        tokensBefore,
        tokensAfter,
      })
    } catch (error) {
      // 事件上报失败不影响折叠本身,但必须可见(fail loud 于日志,不静默吞错)
      console.error?.(`[pi-kernel] context/compacted 事件上报异常:${String(error)}`)
    }
    return result
  }
}
