// durable/governance.ts — 治理核三 Doc（v2 迁移 M0）：审批单/预算簿/范围声明。
// 全部落在官方 defineDoc/defineDocFamily 原语上：
//   审批单 = conversation 文档族（rewindable, key=审批单号）——决策历史可回溯(snapshotAsOf)
//   预算簿 = conversation-latest 单例——只关心当前余额,小对象全量基线
//   范围声明 = session 单例——全会话一份根授权表(M2 起 sync 到 AgentDoc.cwd + tool hook 执法)
// 语义：tx.doc() 返回 Draft(=深可变的文档值本体),直改即被 delta 追踪;
//       commit 返回值需 copyJson 成普通 JSON 离开事务作用域。
// 红线：底座零业务——只管治理语义（审批状态机/预算账本/根授权分级），不解释业务。

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { copyJson, type Context } from '@earendil-works/chord'
import {
  defineDoc,
  defineDocFamily,
  type ConversationId,
  type Session,
  type Tx,
} from '@earendil-works/pi-durable'

const PLAIN = { omitUndefinedProperties: true } as const

type GovernanceContext = Context

// ---------- 审批单：per-conversation 可回溯文档族 ----------

export type ApprovalState = {
  tool: string
  inputSummary: string
  reason?: string
  status: 'pending' | 'approved' | 'denied'
  decidedBy?: 'user' | 'auto' | 'policy'
  decisionReason?: string
  createdAt: number
  decidedAt?: number
}

export type ApprovalSeed = {
  tool: string
  inputSummary: string
  reason?: string
}

/** 决策落定(status 离开 pending)即存完整基线,历史单据按快照回读。 */
export const ApprovalDoc = defineDocFamily<ApprovalState, ApprovalSeed>({
  kind: 'ar.governance.approval',
  version: 1,
  scope: 'conversation',
  history: 'rewindable',
  fork: 'asOf',
  family: true,
  initial(seed) {
    return { status: 'pending', createdAt: Date.now(), ...seed }
  },
  checkpointWhen(value) {
    return value.status !== 'pending'
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.governance.approval: 无法迁移版本 ${fromVersion}`)
    return value as ApprovalState
  },
})

// ---------- 预算簿：conversation-latest 单例 ----------

export type BudgetState = {
  /** 日预算上限(模型成本单位);0 = 不限 */
  limitPerDay: number
  /** 按日累计支出(key=YYYY-MM-DD) */
  spentByDay: Record<string, number>
  blocked: boolean
  blockedReason?: string
}

function initialBudget(): BudgetState {
  return { limitPerDay: 0, spentByDay: {}, blocked: false }
}

export const BudgetDoc = defineDoc<BudgetState>({
  kind: 'ar.governance.budget',
  version: 1,
  scope: 'conversation',
  history: 'latest',
  fork: 'current',
  initial: initialBudget,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.governance.budget: 无法迁移版本 ${fromVersion}`)
    return value as BudgetState
  },
})

// ---------- 范围声明：session 单例 ----------

export type ScopeRootMode = 'workspace' | 'read' | 'write'

export type ScopeRoot = {
  path: string
  mode: ScopeRootMode
  grantedAt: number
  source: 'implicit' | 'user'
}

export type ScopeState = {
  roots: ScopeRoot[]
  /** 执法开关;false 时仅登记不拦截(M2 tool hook 接管后默认 true) */
  enforced: boolean
}

function initialScope(): ScopeState {
  return { roots: [], enforced: false }
}

export const ScopeDoc = defineDoc<ScopeState>({
  kind: 'ar.governance.scope',
  version: 1,
  scope: 'session',
  initial: initialScope,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.governance.scope: 无法迁移版本 ${fromVersion}`)
    return value as ScopeState
  },
})

// ---------- 治理操作面（薄封装：tx.doc 直改,语义留在 Doc 定义处） ----------

/** 提审:登记一张 pending 审批单并返回其快照。 */
export async function createApprovalTicket(
  session: Session,
  conversationId: ConversationId,
  ticketId: string,
  seed: ApprovalSeed,
  context: GovernanceContext = BACKGROUND_CONTEXT,
): Promise<ApprovalState> {
  return session.commit(async (tx: Tx) => {
    const doc = await tx.doc(ApprovalDoc, conversationId, ticketId, seed)
    return copyJson(doc, PLAIN) as ApprovalState
  }, context)
}

/** 决策:pending → approved/denied,终态不可再动。 */
export async function decideApprovalTicket(
  session: Session,
  conversationId: ConversationId,
  ticketId: string,
  decision: { approved: boolean; decidedBy: 'user' | 'auto' | 'policy'; decisionReason?: string },
  context: GovernanceContext = BACKGROUND_CONTEXT,
): Promise<ApprovalState> {
  return session.commit(async (tx: Tx) => {
    const doc = await tx.doc(ApprovalDoc, conversationId, ticketId, {
      tool: '(unknown)',
      inputSummary: '',
    })
    if (doc.status !== 'pending') {
      throw new Error(`审批单 ${ticketId} 已终态(${doc.status}),不可再动`)
    }
    doc.status = decision.approved ? 'approved' : 'denied'
    doc.decidedBy = decision.decidedBy
    if (decision.decisionReason !== undefined) doc.decisionReason = decision.decisionReason
    doc.decidedAt = Date.now()
    return copyJson(doc, PLAIN) as ApprovalState
  }, context)
}

/** 读当前余额(缺省=初始零账本)。 */
export async function readBudget(
  session: Session,
  conversationId: ConversationId,
  context: GovernanceContext = BACKGROUND_CONTEXT,
): Promise<BudgetState> {
  const snapshot = await session.snapshot(BudgetDoc, conversationId, context)
  return snapshot ?? initialBudget()
}

/** 记账:按日累计支出;超限自动 blocked(M1 起 hook 在 GenerationTask 前后执法读它)。 */
export async function chargeBudget(
  session: Session,
  conversationId: ConversationId,
  day: string,
  amount: number,
  context: GovernanceContext = BACKGROUND_CONTEXT,
): Promise<BudgetState> {
  return session.commit(async (tx: Tx) => {
    const doc = await tx.doc(BudgetDoc, conversationId)
    const spent = (doc.spentByDay[day] ?? 0) + amount
    doc.spentByDay[day] = spent
    if (doc.limitPerDay > 0 && spent > doc.limitPerDay && !doc.blocked) {
      doc.blocked = true
      doc.blockedReason = `日支出 ${spent} 超上限 ${doc.limitPerDay}`
    }
    return copyJson(doc, PLAIN) as BudgetState
  }, context)
}

/** 设限:更新日预算上限(0=不限)。 */
export async function setBudgetLimit(
  session: Session,
  conversationId: ConversationId,
  limitPerDay: number,
  context: GovernanceContext = BACKGROUND_CONTEXT,
): Promise<BudgetState> {
  return session.commit(async (tx: Tx) => {
    const doc = await tx.doc(BudgetDoc, conversationId)
    doc.limitPerDay = limitPerDay
    return copyJson(doc, PLAIN) as BudgetState
  }, context)
}

/** 读范围声明(缺省=空表)。 */
export async function readScope(session: Session, context: GovernanceContext = BACKGROUND_CONTEXT): Promise<ScopeState> {
  const snapshot = await session.snapshot(ScopeDoc, context)
  return snapshot ?? initialScope()
}

/** 授权:登记一根(重复路径覆盖模式);workspace 隐式根与 user 授权分级。 */
export async function grantScopeRoot(
  session: Session,
  root: { path: string; mode: ScopeRootMode; source?: 'implicit' | 'user' },
  context: GovernanceContext = BACKGROUND_CONTEXT,
): Promise<ScopeState> {
  return session.commit(async (tx: Tx) => {
    const doc = await tx.doc(ScopeDoc)
    const roots = [...doc.roots]
    const index = roots.findIndex((item) => item.path === root.path)
    const entry: ScopeRoot = {
      path: root.path,
      mode: root.mode,
      grantedAt: Date.now(),
      source: root.source ?? 'user',
    }
    if (index >= 0) roots[index] = { ...roots[index], ...entry }
    else roots.push(entry)
    doc.roots = roots
    return copyJson(doc, PLAIN) as ScopeState
  }, context)
}
