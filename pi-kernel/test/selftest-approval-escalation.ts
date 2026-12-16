// test/selftest-approval-escalation.ts — 审批升级协议自测（DSH 模式:首次拒绝+机器可读提示 → 原样重试 → 人工确认/headless 终裁）
import assert from 'node:assert/strict'
import { ApprovalGate, ESCALATION_HINT } from '../extensions/approval-audit.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // 1. 无 UI(headless deny):首次 → 拒绝 + 升级提示;原样重试 → headless 终裁拒绝(不再带提示)
  const gate = new ApprovalGate(() => {}, 'deny')
  gate.require('bash', { reason: '执行命令需人工确认' })
  const first = await gate.checkWithEscalation({ tool: 'bash', input: { command: 'echo hi' } })
  ok(first.approved === false && first.escalationHint === ESCALATION_HINT, '首次应拒绝并带机器可读升级提示')
  ok(ESCALATION_HINT.includes('retry this exact tool call'), '提示应含原样重试指引')
  const second = await gate.checkWithEscalation({ tool: 'bash', input: { command: 'echo hi' } })
  ok(second.approved === false && second.escalationHint === undefined, '原样重试应走 headless 终裁(不再带提示)')

  // 2. 参数不同 → 视为新请求,重新握手
  const fresh = await gate.checkWithEscalation({ tool: 'bash', input: { command: 'echo different' } })
  ok(fresh.escalationHint === ESCALATION_HINT, '不同参数应重新握手(新升级提示)')

  // 3. UI 模式:首次提示 → 原样重试 → 弹人工确认(允许则放行)
  const gateUi = new ApprovalGate(() => {}, 'deny')
  gateUi.require('file_write', { reason: '写文件需人工确认' })
  gateUi.setUI({ confirm: async () => true })
  const u1 = await gateUi.checkWithEscalation({ tool: 'file_write', input: { path: 'a.txt' } })
  ok(u1.approved === false && u1.escalationHint !== undefined, 'UI 模式首次也应先拒绝+提示')
  const u2 = await gateUi.checkWithEscalation({ tool: 'file_write', input: { path: 'a.txt' } })
  ok(u2.approved === true && u2.via === 'user', '原样重试应弹人工确认并放行')

  // 4. UI 拒绝:重试后人工拒绝即终拒
  const gateUiDeny = new ApprovalGate(() => {}, 'deny')
  gateUiDeny.require('file_write')
  gateUiDeny.setUI({ confirm: async () => false })
  await gateUiDeny.checkWithEscalation({ tool: 'file_write', input: { path: 'b.txt' } })
  const d2 = await gateUiDeny.checkWithEscalation({ tool: 'file_write', input: { path: 'b.txt' } })
  ok(d2.approved === false && d2.via === 'user', '人工拒绝应终拒(via=user)')

  // 5. 非审批工具不受影响
  const free = await gate.checkWithEscalation({ tool: 'file_read', input: { path: 'x' } })
  ok(free.approved === true && free.via === 'policy', '免审工具应直接放行')

  console.log(`selftest-approval-escalation: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
