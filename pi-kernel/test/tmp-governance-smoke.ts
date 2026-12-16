// test/tmp-governance-smoke.ts — M0 验收:治理三 Doc(审批/预算/范围)落官方 defineDoc + sqlite 重启回读。
// 运行:npx jiti test/tmp-governance-smoke.ts

import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createDurableApp } from '../durable/app.ts'
import {
  ApprovalDoc,
  BudgetDoc,
  ScopeDoc,
  chargeBudget,
  createApprovalTicket,
  decideApprovalTicket,
  grantScopeRoot,
  readBudget,
  readScope,
  setBudgetLimit,
} from '../durable/governance.ts'

const stateDir = mkdtempSync(join(tmpdir(), 'pi-gov-'))
let passed = 0
function ok(name: string, condition: boolean) {
  assert.ok(condition, name)
  passed++
  console.log(`  ok  ${name}`)
}

async function main() {
  // ---------- 第一段:装配 + 治理操作 ----------
  const app = await createDurableApp({ stateDir })
  const conversationId = app.root.id
  const session = app.harness

  const ticket = await createApprovalTicket(session, conversationId, 'T-001', {
    tool: 'write_file',
    inputSummary: '{"path":"a.txt"}',
    reason: '写操作需人工确认',
  })
  ok('审批单:create 落 pending + 工具名/摘要/时间', ticket.status === 'pending' && ticket.tool === 'write_file' && ticket.createdAt > 0)

  const decided = await decideApprovalTicket(session, conversationId, 'T-001', {
    approved: true,
    decidedBy: 'user',
  })
  ok('审批单:decide pending→approved(user)', decided.status === 'approved' && decided.decidedBy === 'user' && decided.decidedAt !== undefined)

  await assert.rejects(
    () => decideApprovalTicket(session, conversationId, 'T-001', { approved: false, decidedBy: 'user' }),
    /已终态/,
    '审批单:终态不可再动',
  )
  ok('审批单:终态再 decide 抛错(状态机红线)', true)

  await setBudgetLimit(session, conversationId, 100)
  await chargeBudget(session, conversationId, '2026-10-28', 60)
  const midBudget = await readBudget(session, conversationId)
  ok('预算:设限 100 + 记账 60 未触线', midBudget.limitPerDay === 100 && midBudget.spentByDay['2026-10-28'] === 60 && !midBudget.blocked)

  await chargeBudget(session, conversationId, '2026-10-28', 50)
  const overBudget = await readBudget(session, conversationId)
  ok(
    '预算:累计 110 超限自动 blocked',
    overBudget.spentByDay['2026-10-28'] === 110 && overBudget.blocked === true && (overBudget.blockedReason ?? '').includes('110'),
  )

  await grantScopeRoot(session, { path: 'D:/work/repo', mode: 'write', source: 'user' })
  await grantScopeRoot(session, { path: 'D:/work/repo', mode: 'read', source: 'user' })
  const scope = await readScope(session)
  const repoRoot = scope.roots.find((r) => r.path === 'D:/work/repo')
  ok('范围:授权登记 + 同路径覆盖(read 覆盖 write)', scope.roots.length === 1 && repoRoot?.mode === 'read')

  await app.close()

  // ---------- 第二段:重启回读(sqlite 单库) ----------
  const app2 = await createDurableApp({ stateDir })
  const session2 = app2.harness
  assert.equal(app2.root.id, conversationId, '重启后 root conversation 不变')

  const ticketAfter = await session2.snapshot(ApprovalDoc, conversationId, 'T-001', BACKGROUND_CONTEXT)
  ok(
    '重启回读:审批单 approved 状态恢复',
    ticketAfter?.status === 'approved' && ticketAfter?.decidedBy === 'user',
  )

  const budgetAfter = await readBudget(session2, conversationId)
  ok(
    '重启回读:预算账本(上限/日累计/blocked)恢复',
    budgetAfter.limitPerDay === 100 && budgetAfter.spentByDay['2026-10-28'] === 110 && budgetAfter.blocked === true,
  )

  const scopeAfter = await readScope(session2)
  ok('重启回读:范围声明(根表)恢复', scopeAfter.roots.length === 1 && scopeAfter.roots[0]?.path === 'D:/work/repo')

  // 迁移链红线:版本不符即抛
  const badDoc = ApprovalDoc.definition
  assert.throws(() => badDoc.migrate!({ status: 'pending' }, 2), /无法迁移版本 2/)
  ok('迁移链:未知版本抛错(不做静默兼容)', true)

  await app2.close()
  console.log(`\n全部通过:${passed} passed, 0 failed`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
