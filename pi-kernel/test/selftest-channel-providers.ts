// test/selftest-channel-providers.ts — 真实渠道适配器自测(零业务):Slack 出站(假 fetch)/Slack·WhatsApp 入站验签/归一化
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { SlackProvider, verifySlackSignature, verifyWhatsAppSignature, normalizeSlackInbound, normalizeWhatsAppInbound } from '../durable/channel-providers.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

const SECRET = 'slack-signing-secret-test'
const APP_SECRET = 'whatsapp-app-secret-test'

async function main(): Promise<void> {
  // ① Slack 出站:未配置诚实降级
  const unconfigured = new SlackProvider(undefined)
  const r0 = await unconfigured.send({ channel: 'slack' as never, to: 'C01', text: 'x' }, fetch)
  ok(r0.status === 'failed' && r0.error!.includes('SLACK_BOT_TOKEN'), '未配置应诚实报错')

  // ② Slack 出站:假 fetch 断言 URL/头/体;成功返回 ts
  let captured: { url: string; headers: Record<string, string>; body: string } | null = null
  const provider = new SlackProvider('xoxb-test')
  const r1 = await provider.send({ channel: 'slack' as never, to: 'C01ABC', text: '你好' }, async (url, init) => {
    captured = { url: String(url), headers: (init?.headers ?? {}) as Record<string, string>, body: String(init?.body) }
    return new Response(JSON.stringify({ ok: true, ts: '1712345678.000100' }), { status: 200 })
  })
  ok(captured!.url === 'https://slack.com/api/chat.postMessage', 'chat.postMessage 端点')
  ok(captured!.headers.authorization === 'Bearer xoxb-test', 'Bearer token 头')
  ok((JSON.parse(captured!.body) as { channel: string }).channel === 'C01ABC', '出站体含目标频道')
  ok(r1.status === 'sent' && r1.providerMessageId === '1712345678.000100', '成功应返回消息 ts')

  // ③ Slack 出站:API ok=false 诚实失败
  const r2 = await provider.send({ channel: 'slack' as never, to: 'C-BAD', text: 'x' }, async () => new Response(JSON.stringify({ ok: false, error: 'channel_not_found' }), { status: 200 }))
  ok(r2.status === 'failed' && r2.error === 'channel_not_found', 'API 错误应透传')

  // ④ Slack 入站验签:正确签名 + 时窗内 → true
  const ts = Math.floor(Date.now() / 1000).toString()
  const body = JSON.stringify({ event: { type: 'message' } })
  const sig = 'v0=' + createHmac('sha256', SECRET).update(`v0:${ts}:${body}`, 'utf8').digest('hex')
  ok(verifySlackSignature({ signingSecret: SECRET, signature: sig, timestamp: ts, body, nowSec: Number(ts) }) === true, '正确签名应通过')

  // ⑤ 篡改体 / 错误签名 / 超时窗 → false
  ok(verifySlackSignature({ signingSecret: SECRET, signature: sig, timestamp: ts, body: body + 'tampered', nowSec: Number(ts) }) === false, '篡改体应拒绝')
  ok(verifySlackSignature({ signingSecret: SECRET, signature: 'v0=deadbeef', timestamp: ts, body, nowSec: Number(ts) }) === false, '错误签名应拒绝')
  ok(verifySlackSignature({ signingSecret: SECRET, signature: sig, timestamp: (Number(ts) - 3600).toString(), body, nowSec: Number(ts) }) === false, '超时窗应拒绝')

  // ⑥ WhatsApp 入站验签:正确 / 错误
  const waBody = JSON.stringify({ entry: [] })
  const waSig = 'sha256=' + createHmac('sha256', APP_SECRET).update(waBody, 'utf8').digest('hex')
  ok(verifyWhatsAppSignature({ appSecret: APP_SECRET, signature: waSig, body: waBody }) === true, 'WhatsApp 正确签名应通过')
  ok(verifyWhatsAppSignature({ appSecret: APP_SECRET, signature: 'sha256=00', body: waBody }) === false, 'WhatsApp 错误签名应拒绝')

  // ⑦ 归一:Slack message 事件 → 形状;bot/非 message → null
  const s = normalizeSlackInbound({ event: { type: 'message', ts: '1712345678.000200', channel: 'C01ABC', user: 'U1', text: '查一下' } })
  ok(s !== null && s.channel === 'slack' && s.peer === 'C01ABC' && s.from === 'U1' && s.text === '查一下', 'Slack 入站应归一')
  ok(normalizeSlackInbound({ event: { type: 'app_mention', ts: '1', text: 'x' } }) === null, '非 message 事件应跳过')
  ok(normalizeSlackInbound({ event: { type: 'message', ts: '1', text: 'bot', bot_id: 'B1' } }) === null, 'bot 消息应跳过')

  // ⑧ 归一:WhatsApp payload → 形状;status 回执 → null
  const w = normalizeWhatsAppInbound({ entry: [{ changes: [{ value: { messages: [{ id: 'wamid.1', from: '8613800000000', timestamp: '1712345678', text: { body: '你好' } }] } }] }] })
  ok(w !== null && w.channel === 'whatsapp' && w.peer === '8613800000000' && w.text === '你好', 'WhatsApp 入站应归一')
  ok(normalizeWhatsAppInbound({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.1', status: 'delivered' }] } }] }] }) === null, 'status 回执应跳过')

  console.log(`selftest-channel-providers: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
