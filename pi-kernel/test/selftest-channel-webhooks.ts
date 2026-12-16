// test/selftest-channel-webhooks.ts — 真实渠道 webhook 端点处理器自测(零业务):握手/验签/编排/诚实降级
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMessageGateway } from '../durable/message-gateway.ts'
import { createTaskQueue } from '../durable/task-queue.ts'
import { createChannelInboundRouter, createChannelWebhookHandler } from '../durable/channel-inbound.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

const SLACK_SECRET = 'slack-signing-test'
const WA_SECRET = 'wa-app-secret-test'
const WA_TOKEN = 'wa-verify-token-test'

async function cleanup(path: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    try {
      rmSync(path, { recursive: true, force: true })
      return
    } catch {
      if (i === 4) return
      await new Promise((r) => setTimeout(r, 200))
    }
  }
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'channel-webhooks-'))
  try {
    const gateway = createMessageGateway({ stateDir: join(dir, 'gw') })
    const queue = createTaskQueue({ stateDir: join(dir, 'tq') })
    const router = createChannelInboundRouter({ gateway, taskQueue: queue, autoTask: true })
    const handler = createChannelWebhookHandler({
      router,
      slackSigningSecret: SLACK_SECRET,
      whatsappAppSecret: WA_SECRET,
      whatsappVerifyToken: WA_TOKEN,
    })

    // ① Slack URL 验证握手:challenge 原样回(无需验签)
    const challengeBody = JSON.stringify({ type: 'url_verification', challenge: 'ch_abc123' })
    const c = await handler.slack({}, challengeBody)
    ok(c.status === 200 && (c.body as { challenge?: string }).challenge === 'ch_abc123', 'Slack challenge 握手应原样回显')

    // ② Slack 消息:正确签名(新鲜时间戳,验签含 ±300s 窗)→ 编排(收件箱 + 任务)
    const ts = Math.floor(Date.now() / 1000).toString()
    const eventBody = JSON.stringify({ type: 'event_callback', event: { type: 'message', ts: `${ts}.000500`, channel: 'C01ABC', user: 'U1', text: '查一下发货' } })
    const sig = 'v0=' + createHmac('sha256', SLACK_SECRET).update(`v0:${ts}:${eventBody}`, 'utf8').digest('hex')
    const s = await handler.slack({ 'X-Slack-Signature': sig, 'X-Slack-Request-Timestamp': ts }, eventBody)
    ok(s.status === 200 && (s.body as { ok?: boolean }).ok === true, '正确签名应编排成功')
    const slackTask = (s.body as { task?: { instructions?: string } }).task
    ok((slackTask?.instructions ?? '').startsWith('[channel:slack]'), 'autoTask 应带渠道来源标记')

    // ③ Slack 错误签名 → 401
    const bad = await handler.slack({ 'X-Slack-Signature': 'v0=00', 'X-Slack-Request-Timestamp': ts }, eventBody)
    ok(bad.status === 401, '错误签名应 401')

    // ④ 未配置密钥 → 501 诚实
    const bare = createChannelWebhookHandler({ router })
    const b = await bare.slack({}, eventBody)
    ok(b.status === 501, '未配置应 501 诚实')

    // ⑤ WhatsApp GET 握手:token 匹配回显 challenge
    const wv = handler.whatsappVerify({ 'hub.mode': 'subscribe', 'hub.verify_token': WA_TOKEN, 'hub.challenge': 'ch_wa' })
    ok(wv.status === 200 && (wv.body as { challenge?: string }).challenge === 'ch_wa', 'WhatsApp GET 握手应回显')
    const wvBad = handler.whatsappVerify({ 'hub.mode': 'subscribe', 'hub.verify_token': 'nope', 'hub.challenge': 'x' })
    ok(wvBad.status === 403, 'token 不匹配应 403')

    // ⑥ WhatsApp POST:正确签名 → 编排;同 id 重放 → duplicate
    const waPayload = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: 'wamid.9', from: '8613800000000', timestamp: '1712345678', text: { body: '查订单' } }] } }] }] })
    const waSig = 'sha256=' + createHmac('sha256', WA_SECRET).update(waPayload, 'utf8').digest('hex')
    const w = await handler.whatsapp({ 'X-Hub-Signature-256': waSig }, waPayload)
    ok(w.status === 200 && (w.body as { ok?: boolean }).ok === true, 'WhatsApp 正确签名应编排成功')
    const w2 = await handler.whatsapp({ 'X-Hub-Signature-256': waSig }, waPayload)
    ok((w2.body as { duplicate?: boolean }).duplicate === true, '同 id 重放应标记 duplicate')

    // ⑦ 收件箱落账:两条入站(whatsapp 1 + slack 1)跨网关可见
    const gateway2 = createMessageGateway({ stateDir: join(dir, 'gw') })
    ok(gateway2.unread('whatsapp') >= 1 && gateway2.unread('slack') >= 1, '两渠道收件箱应各有入站')
  } finally {
    await cleanup(dir)
  }
  console.log(`selftest-channel-webhooks: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
