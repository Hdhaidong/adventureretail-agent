// test/selftest-mailer-draft.ts — P1-⑦ 邮件全链自测（draft-gate → createDraftDeliverer → mailer.deliver：approve 后真发信/渠道校验）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDraftGate } from '../durable/draft-gate.ts'
import { createDraftDeliverer, type MailMessage } from '../durable/mailer.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'mailer-draft-'))
  const sent: MailMessage[] = []

  // 1. email 草稿 → approve → deliver → 经 deliverer 发信
  const gate = createDraftGate({
    stateDir: join(root, 'g1'),
    deliverer: createDraftDeliverer(async (m) => {
      sent.push(m)
    }),
  })
  const d1 = await gate.enqueue({
    kind: 'crm.followup',
    rendered: { channel: 'email', to: 'a@b.c', subject: 'Hi', body: 'Body' },
    variables: {},
    source: {},
  })
  await gate.approve(d1.id, 'host')
  await gate.deliver(d1.id)
  ok(sent.length === 1 && sent[0].to === 'a@b.c' && sent[0].subject === 'Hi' && sent[0].body === 'Body', 'approved email 草稿应经 deliverer 发信')

  // 2. 渠道不匹配 → 报错（草稿保持 approved 可重试）
  const gate2 = createDraftGate({
    stateDir: join(root, 'g2'),
    deliverer: createDraftDeliverer(async () => {}),
  })
  const d2 = await gate2.enqueue({ kind: 'x', rendered: { channel: 'telegram', to: 'x', body: 'b' }, variables: {}, source: {} })
  await gate2.approve(d2.id, 'host')
  await gate2.deliver(d2.id).then(
    () => ok(false, '渠道不匹配应报错'),
    (e: Error) => ok(e.message.includes('渠道'), '渠道不匹配应报错'),
  )
  ok(gate2.get(d2.id)?.status === 'approved', '渠道不匹配后草稿应保持 approved')

  // 3. 缺 to → 报错
  const gate3 = createDraftGate({
    stateDir: join(root, 'g3'),
    deliverer: createDraftDeliverer(async () => {}),
  })
  const d3 = await gate3.enqueue({ kind: 'x', rendered: { channel: 'email', body: 'b' }, variables: {}, source: {} })
  await gate3.approve(d3.id, 'host')
  await gate3.deliver(d3.id).then(
    () => ok(false, '缺 to 应报错'),
    (e: Error) => ok(e.message.includes('to'), '缺 to 应报错'),
  )

  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-mailer-draft: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
