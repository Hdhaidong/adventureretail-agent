// test/selftest-mailer-native.ts — 邮件通道 durable native 自测（无 SMTP → MOCK 落盘 + deliver + mode）
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNativeMailer } from '../durable/mailer-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'mailer-native-'))

  // 无 SMTP + 无 consent → MOCK 落盘
  const mailer = createNativeMailer({ outboxDir: join(dir, 'outbox') })
  ok(mailer.mode === 'mock', '无 SMTP 应为 mock 模式')
  const { mock } = await mailer.deliver({ to: 'a@b.c', subject: 'Hi', body: 'Body' })
  ok(mock === true, 'deliver 应返回 mock:true')
  ok(readdirSync(join(dir, 'outbox')).length === 1, 'MOCK 应落盘 1 封到 outboxDir')

  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-mailer-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
