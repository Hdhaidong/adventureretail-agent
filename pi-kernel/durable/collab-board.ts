// durable/collab-board.ts — 协作工作板 + 日志 + 自唤醒节拍(P4:对齐 OpenWorker coworker.teams / selfwake)。
// 实证依据(REA on OpenWorker,persona 逐字原文,非反编译):
//   - journal(PYZ 模块名 coworker.teams.journal):
//     personas/builtin/swe-worker/manifest.md:30-31 ——
//     "Journal as you go (journal_append): findings, evidence, decisions — with file:line
//      refs and entities. Your transcript is disposable; the journal is what survives to..."
//     kind 取值:evidence | decision | finding;
//     swe-lead/manifest.md:66-67 —— "Journal decisions as you make them (journal_append,
//      kind=decision) — the next lead reads the journal, not your transcript.";
//     devsecops-lead/manifest.md:17 —— "findings and evidence live in the JOURNAL, board
//      comments carry refs to them. Cases outlive boards".
//   - board(PYZ 模块名 coworker.teams*):
//     swe-lead/manifest.md:14 —— "decomposes work onto a board, staffs a team of worker
//      coworkers, assigns items, and verifies results at review.";
//     :17-19 —— "The board is the shared ground truth; your context window is disposable,
//      the board is not." / "board is per-PROJECT and outlives sessions";
//     :32 —— "propose_work_items (works in any mode; approval creates the items on the board";
//     :48-51 —— "To hold an item back from claiming, assign it to yourself; to turn claiming
//      off board-wide, set the claim policy to lead-only.";
//     posture-worker/manifest.md:31-33,37 —— "Journal EVERYTHING that matters ...
//      Board comments carry REFS to journal entries. ... You NEVER mark your own work done."
//   - selfwake(PYZ 模块名 coworker.selfwake):
//     swe-lead/manifest.md:69-71 —— "call sleep_for: start at 3–5 minutes; when a wake finds
//      nothing changed, double the interval (cap ~20 minutes); tighten back when things get
//      hot. Your timer wakes arrive with a board digest";
//     devops-lead/manifest.md:44-46 —— "Cadence via sleep_for: sweep every 10 minutes when
//      something is open or hot; back off ... Never tighter than 10; never end a wake without
//      a timer set. Quiet sweeps cost the user nothing".
// 设计决策:
//   - board per-board(项目)存活、出会话;生命周期
//     propose(提议)→ approve(宿主核准建项)→ claim(认领)→ submit(交复核)→ verify(宿主复核)。
//     两条同向红线(与 PK-1 审批闸门对齐,AI 不得自办):
//       ① "approval creates the items":propose 只落 proposed,不直接建可认领项;
//          approveProposals / verifyItem / setClaimPolicy 仅宿主/UI 可写(不作模型工具);
//       ② "You NEVER mark your own work done":模型工具 board_submit 仅能把项推到 review,
//          done 只能由宿主 verifyItem 落定,且自评(by === claimedBy/proposedBy)一律拒绝。
//   - journal 独立于 transcript:kind evidence|decision|finding + refs(file:line 引用/实体);
//     append-only 事件流落 collab.jsonl,重启逐行回读 —— transcript 可丢弃,journal 存活。
//   - selfwake 节拍:sleep_for(minutes) 记录下次唤醒;wake(sessionId, boardId) 计算 board
//     digest 并与上次比对:有变化 → 收紧回基准(3 分钟);无变化 → 间隔翻倍(封顶 20 分钟)。
//     底座只发 selfwake.fired(携带 digest)事件,唤醒后做什么由宿主/插件决定(零业务;
//     宿主可在收到事件后重新 sleep_for —— 对齐 "never end a wake without a timer set")。
//   - 事件流 append-only 落 collab.jsonl(board.*/journal.appended/selfwake.*),重启逐行回读;
//     半行/坏行/整文件读失败一律跳过不阻断启动(对齐 draft-gate/task-queue 容错范式)。
//   - 底座零业务红线:工作项内容、日志正文、指派关系全部由调用方注入,底座只做状态机 + 持久化。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export type JournalKind = 'evidence' | 'decision' | 'finding'
export type ClaimPolicy = 'open' | 'lead-only'
export type BoardItemState = 'proposed' | 'open' | 'claimed' | 'review' | 'done' | 'dropped'

export interface JournalEntry {
  id: string
  boardId: string
  kind: JournalKind
  text: string
  /** file:line 引用 / 实体清单(对齐 "with file:line refs and entities") */
  refs: string[]
  by: string
  at: number
}

export interface BoardItem {
  id: string
  boardId: string
  title: string
  detail?: string
  state: BoardItemState
  /** lead 指派受理人(指派给自己 = 对他人保留认领权,对齐 "To hold an item back from claiming") */
  assignee?: string
  /** 认领人(交复核后保留;自评红线据此判定) */
  claimedBy?: string
  proposedBy: string
  createdAt: number
  updatedAt: number
  /** 复核落定人(host/UI;不得与认领人/提议人同一) */
  verifiedBy?: string
  /** 复核否决说明 */
  reviewNote?: string
}

/** board digest(唤醒摘要,对齐 "Your timer wakes arrive with a board digest") */
export interface BoardDigest {
  boardId: string
  claimPolicy: ClaimPolicy
  counts: Record<BoardItemState, number>
  /** 未完结项标题(截断,唤醒摘要用) */
  open: string[]
  /** 归一化签名(自唤醒"有无变化"比对源) */
  signature: string
}

export type CollabEvent =
  | { time: number; kind: 'board.item.proposed'; item: BoardItem }
  | { time: number; kind: 'board.item.approved'; item: BoardItem }
  | { time: number; kind: 'board.item.assigned'; item: BoardItem }
  | { time: number; kind: 'board.item.claimed'; item: BoardItem }
  | { time: number; kind: 'board.item.submitted'; item: BoardItem }
  | { time: number; kind: 'board.item.verified'; item: BoardItem }
  | { time: number; kind: 'board.item.dropped'; item: BoardItem }
  | { time: number; kind: 'board.policy'; boardId: string; claimPolicy: ClaimPolicy; by: string }
  | { time: number; kind: 'journal.appended'; entry: JournalEntry }
  | { time: number; kind: 'selfwake.scheduled'; sessionId: string; boardId: string; intervalMin: number; at: number }
  | {
      time: number
      kind: 'selfwake.fired'
      sessionId: string
      boardId: string
      intervalMin: number
      nextIntervalMin: number
      changed: boolean
      signature: string
      digest: BoardDigest
    }

export interface CollabBoardOptions {
  stateDir: string
  /** 事件回调(每次落盘后触发;SSE 桥接用),抛错不影响主流程 */
  onEvent?: (event: CollabEvent) => void
  /** 基准唤醒分钟(对齐 "start at 3–5 minutes");缺省 3 */
  baseIntervalMin?: number
  /** 间隔封顶分钟(对齐 "cap ~20 minutes");缺省 20 */
  maxIntervalMin?: number
}

export interface SelfwakeState {
  sessionId: string
  boardId: string
  /** 当前节拍(分钟) */
  intervalMin: number
  /** 下次唤醒时刻(sleep_for 记录;宿主据此排程) */
  nextAt: number
  /** 上次唤醒时 digest 是否变化 */
  lastChanged?: boolean
  lastSignature?: string
}

export interface CollabBoard {
  /** 提议工作项(模型工具入口):只落 proposed,须宿主 approve 才成为可认领项 */
  propose(boardId: string, items: Array<{ title?: string; detail?: string }>, by: string): BoardItem[]
  /** 宿主/UI 核准提议 → open(对齐 "approval creates the items on the board") */
  approveProposals(boardId: string, ids: string[], by: string): BoardItem[]
  /** lead 指派受理人(指派给自己 = 保留认领权) */
  assign(id: string, assignee: string, by: string): BoardItem
  /** 认领(模型工具入口):lead-only 策略仅 lead 可认领;已指派他人的项他人不可认领 */
  claim(id: string, by: string, role?: 'lead' | 'worker'): BoardItem
  /** 交复核(模型工具入口):claimed|open → review —— AI 不得落到 done */
  submit(id: string, by: string): BoardItem
  /** 宿主/UI 复核:review → done | claimed(否决回退);自评(by === 认领人/提议人)拒绝 */
  verifyItem(id: string, decision: 'done' | 'reject', by: string, note?: string): BoardItem
  /** 丢弃工作项(宿主/UI) */
  drop(id: string, by: string): BoardItem
  /** 认领策略(读) */
  claimPolicy(boardId: string): ClaimPolicy
  /** 认领策略(写;仅宿主/UI 调用,不作模型工具) */
  setClaimPolicy(boardId: string, policy: ClaimPolicy, by: string): ClaimPolicy
  /** board 协作视图:项清单(创建序) */
  items(boardId: string): BoardItem[]
  /** board 协作视图:digest(唤醒摘要同源) */
  digest(boardId: string): BoardDigest
  /** 日志追加(模型工具入口) */
  journalAppend(boardId: string, kind: JournalKind, text: string, refs: string[], by: string): JournalEntry
  /** 日志读取(时间倒序/正序?此处为追加序) */
  journal(boardId: string, filter?: { kind?: JournalKind }): JournalEntry[]
  /** 自唤醒:sleep_for 记录下次唤醒(模型工具入口) */
  sleepFor(sessionId: string, boardId: string, minutes: number): SelfwakeState
  /** 自唤醒:唤醒(宿主/测试触发) —— 计算 digest、决定新节拍、发 selfwake.fired */
  wake(sessionId: string, boardId: string): {
    state: SelfwakeState
    changed: boolean
    digest: BoardDigest
  }
  /** 自唤醒状态(读) */
  selfwake(sessionId: string): SelfwakeState | undefined
  /** 模型工具集(journal_append/board_propose/board_claim/board_submit/board_view/sleep_for);
   *  核准、复核、认领策略写不在此(宿主红线) */
  readonly extension: Extension
}

const JOURNAL_KINDS = new Set<JournalKind>(['evidence', 'decision', 'finding'])
const POLICIES = new Set<ClaimPolicy>(['open', 'lead-only'])
const TERMINAL: ReadonlySet<BoardItemState> = new Set<BoardItemState>(['done', 'dropped'])
const OPEN_STATES: readonly BoardItemState[] = ['proposed', 'open', 'claimed', 'review']
const ACTOR = 'agent'
const OPEN_TITLE_MAX = 64

// ---------------------------------------------------------------------------
// 主闭包
// ---------------------------------------------------------------------------

export function createCollabBoard(opts: CollabBoardOptions): CollabBoard {
  const file = join(opts.stateDir, 'collab.jsonl').replaceAll('\\', '/')
  const baseIntervalMin = Math.max(1, Math.floor(opts.baseIntervalMin ?? 3))
  const maxIntervalMin = Math.max(baseIntervalMin, Math.floor(opts.maxIntervalMin ?? 20))

  const items = new Map<string, BoardItem>()
  const journalEntries = new Map<string, JournalEntry>()
  const policies = new Map<string, ClaimPolicy>()
  const selfwakes = new Map<string, SelfwakeState>()
  let itemSeq = 0
  let journalSeq = 0

  function append(event: CollabEvent): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存状态(对齐 draft-gate/task-queue 容错)
    }
  }

  function emit(event: CollabEvent): void {
    append(event)
    try {
      opts.onEvent?.(event)
    } catch {
      // SSE 桥接失败不阻断主流程(fail open)
    }
  }

  function policyOf(boardId: string): ClaimPolicy {
    return policies.get(boardId) ?? 'open'
  }

  function itemsOf(boardId: string): BoardItem[] {
    return [...items.values()].filter((item) => item.boardId === boardId)
  }

  function mustGet(id: string): BoardItem {
    const item = items.get(id)
    if (!item) throw new Error(`工作项不存在:${id}`)
    return item
  }

  function touch(item: BoardItem, state: BoardItemState): BoardItem {
    item.state = state
    item.updatedAt = Date.now()
    items.set(item.id, item)
    return item
  }

  function propose(boardId: string, list: Array<{ title?: string; detail?: string }>, by: string): BoardItem[] {
    if (!boardId || String(boardId).trim().length === 0) throw new Error('board 标识不能为空(boardId)')
    if (list.length === 0) throw new Error('提议内容不能为空(items)')
    const out: BoardItem[] = []
    list.forEach((raw, index) => {
      const title = typeof raw?.title === 'string' ? raw.title.trim() : ''
      if (title.length === 0) throw new Error(`第 ${index + 1} 条提议缺少标题(title 不能为空)`)
      itemSeq++
      const now = Date.now()
      const item: BoardItem = {
        id: `b-${itemSeq}`,
        boardId,
        title,
        ...(typeof raw.detail === 'string' && raw.detail.trim().length > 0 ? { detail: raw.detail.trim() } : {}),
        state: 'proposed',
        proposedBy: by,
        createdAt: now,
        updatedAt: now,
      }
      items.set(item.id, item)
      emit({ time: now, kind: 'board.item.proposed', item })
      out.push(item)
    })
    return out
  }

  function approveProposals(boardId: string, ids: string[], by: string): BoardItem[] {
    const target = ids.length > 0 ? ids.map(mustGet) : itemsOf(boardId).filter((item) => item.state === 'proposed')
    const out: BoardItem[] = []
    for (const item of target) {
      if (item.boardId !== boardId) throw new Error(`工作项不属于该 board:${item.id}`)
      if (item.state !== 'proposed') throw new Error(`仅 proposed 可核准,当前 ${item.state}:${item.id}`)
      emit({ time: Date.now(), kind: 'board.item.approved', item: touch(item, 'open') })
      out.push(item)
    }
    return out
  }

  function assign(id: string, assignee: string, by: string): BoardItem {
    const item = mustGet(id)
    if (TERMINAL.has(item.state)) throw new Error(`已归档项不可指派:${id}(${item.state})`)
    const who = String(assignee ?? '').trim()
    if (who.length === 0) throw new Error('受理人不能为空(assignee)')
    item.assignee = who
    emit({ time: Date.now(), kind: 'board.item.assigned', item: touch(item, item.state) })
    return item
  }

  function claim(id: string, by: string, role: 'lead' | 'worker' = 'worker'): BoardItem {
    const item = mustGet(id)
    if (item.state !== 'open') throw new Error(`仅 open 可认领,当前 ${item.state}:${id}(须先经宿主核准)`)
    if (policyOf(item.boardId) === 'lead-only' && role !== 'lead') {
      throw new Error(`认领策略 lead-only:仅 lead 可认领(${id},对齐 "set the claim policy to lead-only")`)
    }
    if (item.assignee !== undefined && item.assignee !== by) {
      throw new Error(`该项已指派给 ${item.assignee},不可由 ${by} 认领(对齐 "To hold an item back from claiming")`)
    }
    item.claimedBy = by
    emit({ time: Date.now(), kind: 'board.item.claimed', item: touch(item, 'claimed') })
    return item
  }

  function submit(id: string, by: string): BoardItem {
    const item = mustGet(id)
    if (item.state !== 'claimed' && item.state !== 'open') {
      throw new Error(`仅 claimed|open 可交复核,当前 ${item.state}:${id}`)
    }
    item.claimedBy = item.claimedBy ?? by
    emit({ time: Date.now(), kind: 'board.item.submitted', item: touch(item, 'review') })
    return item
  }

  function verifyItem(id: string, decision: 'done' | 'reject', by: string, note?: string): BoardItem {
    const item = mustGet(id)
    if (item.state !== 'review') throw new Error(`仅 review 可复核,当前 ${item.state}:${id}`)
    const author = item.claimedBy ?? item.proposedBy
    if (by === author) throw new Error(`不得自评完成:${id}(对齐 "You NEVER mark your own work done")`)
    if (decision === 'done') {
      item.verifiedBy = by
      emit({ time: Date.now(), kind: 'board.item.verified', item: touch(item, 'done') })
      return item
    }
    if (typeof note === 'string' && note.trim().length > 0) item.reviewNote = note.trim()
    emit({ time: Date.now(), kind: 'board.item.verified', item: touch(item, 'claimed') })
    return item
  }

  function dropItem(id: string, by: string): BoardItem {
    const item = mustGet(id)
    if (TERMINAL.has(item.state)) throw new Error(`已归档项不可丢弃:${id}(${item.state})`)
    emit({ time: Date.now(), kind: 'board.item.dropped', item: touch(item, 'dropped') })
    return item
  }

  function setClaimPolicy(boardId: string, policy: ClaimPolicy, by: string): ClaimPolicy {
    if (!POLICIES.has(policy)) throw new Error(`认领策略非法:${String(policy)}(仅 open/lead-only)`)
    policies.set(boardId, policy)
    emit({ time: Date.now(), kind: 'board.policy', boardId, claimPolicy: policy, by })
    return policy
  }

  function digest(boardId: string): BoardDigest {
    const list = itemsOf(boardId)
    const counts = { proposed: 0, open: 0, claimed: 0, review: 0, done: 0, dropped: 0 } as Record<BoardItemState, number>
    const open: string[] = []
    for (const item of list) {
      counts[item.state]++
      if (!TERMINAL.has(item.state)) {
        const title = item.title.length > OPEN_TITLE_MAX ? `${item.title.slice(0, OPEN_TITLE_MAX)}…` : item.title
        open.push(`${item.id}·${item.state}·${title}`)
      }
    }
    return {
      boardId,
      claimPolicy: policyOf(boardId),
      counts,
      open,
      signature: `${policyOf(boardId)}|${OPEN_STATES.map((s) => counts[s]).join(',')}|${open.join(';')}`,
    }
  }

  function journalAppend(boardId: string, kind: JournalKind, text: string, refs: string[], by: string): JournalEntry {
    if (!JOURNAL_KINDS.has(kind)) throw new Error(`日志类型非法:${String(kind)}(仅 evidence/decision/finding)`)
    const body = typeof text === 'string' ? text.trim() : ''
    if (body.length === 0) throw new Error('日志正文不能为空(text)')
    journalSeq++
    const entry: JournalEntry = {
      id: `j-${journalSeq}`,
      boardId,
      kind,
      text: body,
      refs: (refs ?? []).map((ref) => String(ref)).filter((ref) => ref.trim().length > 0),
      by,
      at: Date.now(),
    }
    journalEntries.set(entry.id, entry)
    emit({ time: entry.at, kind: 'journal.appended', entry })
    return entry
  }

  function journal(boardId: string, filter?: { kind?: JournalKind }): JournalEntry[] {
    let all = [...journalEntries.values()].filter((entry) => entry.boardId === boardId)
    if (filter?.kind) all = all.filter((entry) => entry.kind === filter.kind)
    return all
  }

  function sleepFor(sessionId: string, boardId: string, minutes: number): SelfwakeState {
    const mins = Math.floor(Number(minutes))
    if (!Number.isFinite(mins) || mins <= 0) throw new Error(`sleep_for 分钟数非法:${String(minutes)}(须为正整数)`)
    const intervalMin = Math.min(Math.max(mins, 1), maxIntervalMin)
    const state: SelfwakeState = {
      sessionId,
      boardId,
      intervalMin,
      nextAt: Date.now() + intervalMin * 60_000,
    }
    const prev = selfwakes.get(sessionId)
    if (prev?.lastSignature !== undefined) {
      state.lastSignature = prev.lastSignature
      if (prev.lastChanged !== undefined) state.lastChanged = prev.lastChanged
    }
    selfwakes.set(sessionId, state)
    emit({ time: Date.now(), kind: 'selfwake.scheduled', sessionId, boardId, intervalMin, at: state.nextAt })
    return state
  }

  function wake(sessionId: string, boardId: string): { state: SelfwakeState; changed: boolean; digest: BoardDigest } {
    const snapshot = digest(boardId)
    const prev = selfwakes.get(sessionId)
    const prevInterval = prev?.intervalMin ?? baseIntervalMin
    const changed = prev?.lastSignature === undefined ? true : prev.lastSignature !== snapshot.signature
    // 有变化 → 收紧回基准;无变化 → 间隔翻倍(封顶 maxIntervalMin)(对齐 "double the interval (cap ~20 minutes)")
    const nextIntervalMin = changed ? baseIntervalMin : Math.min(prevInterval * 2, maxIntervalMin)
    const state: SelfwakeState = {
      sessionId,
      boardId,
      intervalMin: nextIntervalMin,
      nextAt: Date.now() + nextIntervalMin * 60_000,
      lastChanged: changed,
      lastSignature: snapshot.signature,
    }
    selfwakes.set(sessionId, state)
    emit({
      time: Date.now(),
      kind: 'selfwake.fired',
      sessionId,
      boardId,
      intervalMin: prevInterval,
      nextIntervalMin,
      changed,
      signature: snapshot.signature,
      digest: snapshot,
    })
    return { state, changed, digest: snapshot }
  }

  // 重启回读:board 项(后写覆盖)/ 日志(追加去重)/ 策略 / 自唤醒状态(后写覆盖)
  if (existsSync(file)) {
    try {
      const lines = readFileSync(file, 'utf8').split('\n')
      for (const line of lines) {
        if (line.trim().length === 0) continue
        try {
          const event = JSON.parse(line) as CollabEvent
          if (event.kind === 'board.item.proposed' || event.kind.startsWith('board.item.')) {
            const item = (event as { item?: BoardItem }).item
            if (!item?.id) continue
            items.set(item.id, item)
            const n = Number(item.id.slice(2))
            if (Number.isInteger(n) && n > itemSeq) itemSeq = n
          } else if (event.kind === 'journal.appended') {
            const entry = event.entry
            if (!entry?.id) continue
            journalEntries.set(entry.id, entry)
            const n = Number(entry.id.slice(2))
            if (Number.isInteger(n) && n > journalSeq) journalSeq = n
          } else if (event.kind === 'board.policy') {
            policies.set(event.boardId, event.claimPolicy)
          } else if (event.kind === 'selfwake.scheduled' || event.kind === 'selfwake.fired') {
            selfwakes.set(event.sessionId, {
              sessionId: event.sessionId,
              boardId: event.boardId,
              intervalMin: event.kind === 'selfwake.fired' ? event.nextIntervalMin : event.intervalMin,
              nextAt: event.kind === 'selfwake.fired' ? Date.now() : event.at,
              ...(event.kind === 'selfwake.fired' ? { lastChanged: event.changed, lastSignature: event.signature } : {}),
            })
          }
        } catch {
          // 半行(并发写入)跳过
        }
      }
    } catch {
      // 整文件读失败按空空启动(不阻断)
    }
  }

  // -------------------------------------------------------------------------
  // 模型工具(P4):journal_append / board_propose / board_claim / board_submit /
  // board_view / sleep_for —— 均为「提议·认领·交复核·读」方向;
  // 核准(approveProposals)、复核落定(verifyItem)、认领策略(setClaimPolicy) 均不在此,
  // 仅宿主/UI 可写(与 PK-1 审批闸门同向红线:AI 不得自行建项/自评完成/自行改策略)。
  // -------------------------------------------------------------------------

  function renderBoard(boardId: string): string {
    const snapshot = digest(boardId)
    const head = `[板 ${boardId}] 认领策略:${snapshot.claimPolicy} · 计数 ${OPEN_STATES.map((s) => `${s}=${snapshot.counts[s]}`).join(' ')}`
    const rows = itemsOf(boardId).map(
      (item) => `[${item.state}] ${item.id} ${item.title}${item.assignee ? ` (指派:${item.assignee})` : ''}${item.claimedBy ? ` (认领:${item.claimedBy})` : ''}`,
    )
    const logs = journal(boardId).slice(-5).map((entry) => `· [${entry.kind}] ${entry.id} ${entry.text}${entry.refs.length > 0 ? ` (${entry.refs.join(', ')})` : ''}`)
    return [head, ...(rows.length > 0 ? rows : ['(无工作项)']), '--- 日志尾 5 ---', ...(logs.length > 0 ? logs : ['(无日志)'])].join('\n')
  }

  const journalAppendTool = defineTool({
    name: 'journal_append',
    description:
      '追加一条协作日志(evidence 证据 / decision 决策 / finding 发现),带 file:line 引用与实体。' +
      '日志独立于会话记录(transcript 可丢弃,journal 存活)—— 关键发现与决策务必落日志。',
    parameters: Type.Object({
      boardId: Type.String({ description: '工作板(项目)标识' }),
      kind: Type.String({ description: 'evidence(证据)/decision(决策)/finding(发现)' }),
      text: Type.String({ description: '日志正文(非空)' }),
      refs: Type.Optional(
        Type.Array(Type.String({ description: 'file:line 引用或实体名' }), { description: '引用清单(可省略)' }),
      ),
      by: Type.Optional(Type.String({ description: '记录人(省略 = agent)' })),
    }),
    async execute(args) {
      try {
        const entry = journalAppend(
          args.boardId,
          args.kind as JournalKind,
          args.text,
          args.refs ?? [],
          args.by && args.by.length > 0 ? args.by : ACTOR,
        )
        return { output: [{ type: 'text', text: `已记日志 ${entry.id} [${entry.kind}]${entry.refs.length > 0 ? ` refs=${entry.refs.length}` : ''}` }] }
      } catch (error) {
        return { output: [{ type: 'text', text: `日志追加失败:${error instanceof Error ? error.message : String(error)}` }] }
      }
    },
  })

  const boardProposeTool = defineTool({
    name: 'board_propose',
    description:
      '向工作板提议工作项(proposed)。提议不等于建项:须宿主/UI 核准(approval creates the items)后' +
      '方可被认领;工作板为共享事实源,出会话存活。',
    parameters: Type.Object({
      boardId: Type.String({ description: '工作板(项目)标识' }),
      items: Type.Array(
        Type.Object({
          title: Type.String({ description: '工作项标题(非空)' }),
          detail: Type.Optional(Type.String({ description: '补充说明(可省略)' })),
        }),
        { description: '提议的工作项清单' },
      ),
      by: Type.Optional(Type.String({ description: '提议人(省略 = agent)' })),
    }),
    async execute(args) {
      try {
        const created = propose(args.boardId, args.items ?? [], args.by && args.by.length > 0 ? args.by : ACTOR)
        return {
          output: [
            {
              type: 'text',
              text: `已提议 ${created.length} 项(proposed,待宿主核准):${created.map((item) => item.id).join(', ')}`,
            },
          ],
        }
      } catch (error) {
        return { output: [{ type: 'text', text: `提议失败:${error instanceof Error ? error.message : String(error)}` }] }
      }
    },
  })

  const boardClaimTool = defineTool({
    name: 'board_claim',
    description:
      '认领一个已核准(open)的工作项。策略 lead-only 时仅 lead 可认领;已指派他人的项不可认领。' +
      '认领后把状态推进到 claimed,完成后用 board_submit 交复核(不得自行标记完成)。',
    parameters: Type.Object({
      id: Type.String({ description: '工作项编号(如 b-1)' }),
      role: Type.Optional(Type.String({ description: 'lead(可认领 lead-only 板)/缺省 worker' })),
      by: Type.Optional(Type.String({ description: '认领人(省略 = agent)' })),
    }),
    async execute(args) {
      try {
        const item = claim(args.id, args.by && args.by.length > 0 ? args.by : ACTOR, args.role === 'lead' ? 'lead' : 'worker')
        return { output: [{ type: 'text', text: `已认领 ${item.id}(${item.state})` }] }
      } catch (error) {
        return { output: [{ type: 'text', text: `认领失败:${error instanceof Error ? error.message : String(error)}` }] }
      }
    },
  })

  const boardSubmitTool = defineTool({
    name: 'board_submit',
    description:
      '把工作项交复核(claimed|open → review)。复核落定(done/否决)只有宿主/UI 可做 ——' +
      'AI 绝不能自行标记完成(You NEVER mark your own work done)。',
    parameters: Type.Object({
      id: Type.String({ description: '工作项编号(如 b-1)' }),
      by: Type.Optional(Type.String({ description: '提交人(省略 = agent)' })),
    }),
    async execute(args) {
      try {
        const item = submit(args.id, args.by && args.by.length > 0 ? args.by : ACTOR)
        return { output: [{ type: 'text', text: `${item.id} 已交复核(${item.state},待宿主复核落定)` }] }
      } catch (error) {
        return { output: [{ type: 'text', text: `交复核失败:${error instanceof Error ? error.message : String(error)}` }] }
      }
    },
  })

  const boardViewTool = defineTool({
    name: 'board_view',
    description: '查看工作板视图(认领策略 + 工作项清单 + 日志尾)。工作板是共享事实源,优先读板而非依赖会话记录。',
    parameters: Type.Object({ boardId: Type.String({ description: '工作板(项目)标识' }) }),
    async execute(args) {
      return { output: [{ type: 'text', text: renderBoard(args.boardId) }] }
    },
  })

  const sleepForTool = defineTool({
    name: 'sleep_for',
    description:
      '设定下一次自唤醒(分钟)。起步 3–5 分钟;唤醒后若无变化间隔翻倍(封顶约 20 分钟),有变化则收紧回基准。' +
      '唤醒会携带工作板摘要;绝不在未设定下次唤醒的情况下结束一轮。',
    parameters: Type.Object({
      minutes: Type.Number({ description: '距下次唤醒的分钟数(正整数)' }),
      boardId: Type.String({ description: '本次唤醒关联的工作板标识(唤醒摘要来源)' }),
      sessionId: Type.Optional(Type.String({ description: '会话标识(省略 = default)' })),
    }),
    async execute(args) {
      try {
        const state = sleepFor(args.sessionId && args.sessionId.length > 0 ? args.sessionId : 'default', args.boardId, args.minutes)
        return { output: [{ type: 'text', text: `已设定 ${state.intervalMin} 分钟后唤醒(板 ${state.boardId})` }] }
      } catch (error) {
        return { output: [{ type: 'text', text: `设定唤醒失败:${error instanceof Error ? error.message : String(error)}` }] }
      }
    },
  })

  const extension = defineExtension({
    name: 'collab-board',
    tools: [journalAppendTool, boardProposeTool, boardClaimTool, boardSubmitTool, boardViewTool, sleepForTool],
  })

  return {
    propose,
    approveProposals,
    assign,
    claim,
    submit,
    verifyItem,
    drop: dropItem,
    claimPolicy: policyOf,
    setClaimPolicy,
    items: itemsOf,
    digest,
    journalAppend,
    journal,
    sleepFor,
    wake,
    selfwake: (sessionId) => selfwakes.get(sessionId),
    extension,
  }
}
