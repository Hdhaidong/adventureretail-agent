// scripts/demo-webhook.mjs — 网络钩子效果演示（入站 + 出站）
// 运行：node scripts/demo-webhook.mjs
import { createServer } from 'node:http'
import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCliApp } from '../cli/cli-app.ts'

const stateDir = mkdtempSync(join(tmpdir(), 'pi-webhook-demo-'))
const app = await createCliApp({ stateDir, consolePort: 0 })
const port = app.console.port
console.log(`[demo] PI 控制台: http://127.0.0.1:${port}`)

// ---------- 出站 ----------
const received = []
const receiver = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    received.push({ headers: req.headers, body })
    res.statusCode = 200
    res.end('ok')
  })
})
await new Promise((resolve) => receiver.listen(0, '127.0.0.1', resolve))
const recvPort = receiver.address().port
const recvUrl = `http://127.0.0.1:${recvPort}/hook`
console.log(`[demo] 本地接收端: ${recvUrl}`)

const sub = app.webhooks.subscribe({ url: recvUrl, topics: ['notification.inapp', 'message.inbound'] })
console.log(`[demo] 订阅成功: id=${sub.id} topics=${sub.topics.join(',')} secretSet=${sub.secretSet}`)

app.webhooks.publish('notification.inapp', { level: 'warn', title: '有一条询盘待跟进', at: new Date().toISOString() })
await app.webhooks.flush()
const got = received[0]
console.log('\n[出站] 接收端收到:')
console.log('  topic     =', got.headers['x-webhook-topic'])
console.log('  id        =', got.headers['x-webhook-id'])
console.log('  signature =', got.headers['x-webhook-signature'])
console.log('  body      =', got.body)

// ---------- 入站 ----------
const secret = 'demo-inbound-secret'
app.webhooks.registerInbound('crm', secret)
const event = JSON.stringify({ id: 'evt-demo-1', kind: 'message', channel: 'whatsapp', text: '来自 CRM webhook 的询盘：请报 FOB 价', peer: 'Ali' })
const ts = String(Math.floor(Date.now() / 1000))
const sig = 'sha256=' + createHmac('sha256', secret).update(`${ts}.${event}`).digest('hex')

const res = await fetch(`http://127.0.0.1:${port}/webhooks/crm`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-webhook-timestamp': ts,
    'x-webhook-signature': sig,
  },
  body: event,
})
console.log('\n[入站] POST /webhooks/crm ->', res.status, await res.text())

await new Promise((r) => setTimeout(r, 100))
const history = app.messageGateway.history('whatsapp', { limit: 5 })
console.log('[入站] 消息网关 whatsapp 最近消息:')
for (const m of history) console.log(`  - ${m.direction || 'in'} ${m.text || ''}`)

// 幂等验证
const dup = await fetch(`http://127.0.0.1:${port}/webhooks/crm`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-webhook-timestamp': ts, 'x-webhook-signature': sig },
  body: event,
})
console.log('[入站] 重复投递 ->', dup.status, await dup.text())

// 坏签名
const bad = await fetch(`http://127.0.0.1:${port}/webhooks/crm`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-webhook-timestamp': ts, 'x-webhook-signature': 'sha256=deadbeef' },
  body: event,
})
console.log('[入站] 坏签名 ->', bad.status, await bad.text())

console.log('\n[投递记录]')
for (const d of app.webhooks.deliveries({ limit: 5 })) console.log(`  ${d.topic} -> ${d.url} ${d.status} (${d.attempts} 次)`)

await app.close()
receiver.close()
rmSync(stateDir, { recursive: true, force: true })
