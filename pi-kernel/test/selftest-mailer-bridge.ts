// test/selftest-mailer-bridge.ts — P1-⑦ 装配层自动桥接自测（cli-app 配 mailer → draft-gate 投递自动接 MOCK/SMTP 传输）
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCliApp } from '../cli/cli-app.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'mailer-bridge-'))

  // 配 mailer（无 smtp + 无 consent）→ draft-gate 投递走 mailer MOCK 落盘 outboxDir
  const app = await createCliApp({
    stateDir: join(root, 'app'),
    consolePort: 0,
    mailer: { outboxDir: join(root, 'outbox') },
  })
  const gate = app.draftGate!
  const d = await gate.enqueue({
    kind: 'crm.followup',
    rendered: { channel: 'email', to: 'a@b.c', subject: 'Hi', body: 'Body' },
    variables: {},
    source: {},
  })
  await gate.approve(d.id, 'host')
  await gate.deliver(d.id)
  const outboxFiles = readdirSync(join(root, 'outbox'))
  ok(outboxFiles.length === 1, '配 mailer 后 deliver 应落盘 outboxDir(MOCK)')
  const content = JSON.parse(readFileSync(join(root, 'outbox', outboxFiles[0]!), 'utf8')) as { mock?: boolean; to?: string }
  ok(content.mock === true && content.to === 'a@b.c', 'outbox 内容应 mock:true 且 to 正确')
  await app.close()

  // 不配 mailer → 缺省仍走 createOutboxDeliverer（<stateDir>/outbox），行为不变
  const app2 = await createCliApp({ stateDir: join(root, 'app2'), consolePort: 0 })
  const g2 = app2.draftGate!
  const d2 = await g2.enqueue({ kind: 'x', rendered: { channel: 'email', to: 'x@y.z', subject: 's', body: 'b' }, variables: {}, source: {} })
  await g2.approve(d2.id, 'host')
  await g2.deliver(d2.id)
  ok(readdirSync(join(root, 'app2', 'outbox')).length === 1, '不配 mailer 时缺省 MOCK 落盘 <stateDir>/outbox')
  await app2.close()

  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-mailer-bridge: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
