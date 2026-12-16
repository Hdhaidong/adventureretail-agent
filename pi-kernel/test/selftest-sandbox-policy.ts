// test/selftest-sandbox-policy.ts — 命令策略沙箱自测（deny 先拦/ask 升级握手/allow 放行/自定义规则）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalSandboxProvider } from '../durable/sandbox-provider.ts'
import { createPolicySandboxProvider } from '../durable/sandbox-policy.ts'
import { ApprovalGate } from '../extensions/approval-audit.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const ws = mkdtempSync(join(tmpdir(), 'sbx-policy-'))
  const base = new LocalSandboxProvider()

  // 1. deny 级:危险命令直接拒绝,不触达 provider
  const bare = createPolicySandboxProvider(base)
  await bare.run({ command: 'rm -rf /', cwd: ws }).then(
    () => ok(false, 'rm -rf 应被拒绝'),
    (e: Error) => ok(e.message.includes('命令被策略拒绝') && e.message.includes('递归强删'), 'rm -rf 应 deny 级拒绝'),
  )
  await bare.run({ command: 'format d:', cwd: ws }).then(
    () => ok(false, 'format 应被拒绝'),
    (e: Error) => ok(e.message.includes('格式化'), 'format 应 deny 级拒绝'),
  )

  // 2. allow 级:普通命令放行(受限环境如实报失败,不伪装)
  await bare.run({ command: 'echo policy-allow-ok', cwd: ws }).then(
    (r) => ok(r.stdout.includes('policy-allow-ok'), '普通命令应放行'),
    (e: Error) => ok(e.message.includes('沙箱(local)执行失败'), '受限环境应如实上报'),
  )

  // 3. ask 级:无闸门一律不执行
  await bare.run({ command: 'git push --force origin main', cwd: ws }).then(
    () => ok(false, 'ask 级无闸门应拒绝'),
    (e: Error) => ok(e.message.includes('审批拒绝(auto)'), 'ask 级无闸门应按未确认拒绝'),
  )

  // 4. ask 级:带闸门走升级协议(首次拒+提示 → 原样重试 → UI 允许 → 执行)
  const gate = new ApprovalGate(() => {}, 'deny')
  gate.require('bash_policy', { reason: '破坏性 git 操作需人工确认' })
  gate.setUI({ confirm: async () => true })
  const gated = createPolicySandboxProvider(base, { gate })
  const first = await gated.run({ command: 'git push --force origin main', cwd: ws }).then(
    (r) => ({ denied: false, hint: '', r }),
    (e: Error) => ({ denied: true, hint: e.message, r: null }),
  )
  ok(first.denied && first.hint.includes('escalation available'), 'ask 级首次应拒绝+升级提示')
  const second = await gated.run({ command: 'git push --force origin main', cwd: ws }).then(
    (r) => ({ policyRejected: false, r }),
    (e: Error) => ({ policyRejected: e.message.includes('命令被策略拒绝') || e.message.includes('审批拒绝'), hint: e.message, r: null }),
  )
  ok(!second.policyRejected, '原样重试后 UI 允许应进入 provider(策略层放行)')

  // 5. UI 拒绝:终拒
  const gateDeny = new ApprovalGate(() => {}, 'deny')
  gateDeny.require('bash_policy')
  gateDeny.setUI({ confirm: async () => false })
  const denied = createPolicySandboxProvider(base, { gate: gateDeny })
  await denied.run({ command: 'git reset --hard HEAD~1', cwd: ws }).then(
    () => ok(false, 'UI 拒绝应终拒'),
    () => ok(true, 'UI 拒绝应终拒'),
  )

  // 6. 自定义规则:追加在缺省集之后生效
  const custom = createPolicySandboxProvider(base, {
    rules: [{ pattern: 'deploy-prod', action: 'deny', reason: '生产部署命令被自定义策略拒绝' }],
  })
  await custom.run({ command: './deploy-prod.sh', cwd: ws }).then(
    () => ok(false, '自定义 deny 应拒绝'),
    (e: Error) => ok(e.message.includes('生产部署'), '自定义 deny 应生效'),
  )

  try {
    rmSync(ws, { recursive: true, force: true })
  } catch {
    /* 清理失败不阻断 */
  }
  console.log(`selftest-sandbox-policy: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
