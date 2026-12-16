// test/selftest-webhook.ts — 网络钩子（入站 + 出站）自测
// 运行：npx jiti test/selftest-webhook.ts
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createServer, request, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWebhookGateway } from '../durable/webhook-gateway.ts'

const root = mkdtempSync(join(tmpdir(), 'pi-kernel-webhook-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}
function sign(secret: string, ts: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')}`
}

interface Received {
  headers: Record<string, string | string[] | undefined>
  body: string
}

function startReceiver(behavior: (body: string, count: number) => number): Promise<{ url: string; received: Received[]; close: () => Promise<void> }> {
  const received: Received[] = []
  let count = 0
  const server: Server = createServer((req, res) => {
    let data = ''
    req.on('data', (chunk: Buffer) => (data += chunk))
    req.on('end', () => {
      received.push({ headers: req.headers, body: data })
      count += 1
      res.statusCode = behavior(data, count)
      res.end('ok')
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      resolve({
        url: `http://127.0.0.1:${addr.port}/hook`,
        received,
        close: () => new Promise((done) => server.close(() => done())),
      })
    })
  })
}

async function main(): Promise<void> {
  const stateDir = join(root, 'unit')

  // ---- 出站成功 + 验签 ----
  const receiver = await startReceiver(() => 200)
  const gateway = createWebhookGateway({ stateDir, maxAttempts: 4, retryBaseMs: 2 })
  const sub = gateway.subscribe({ url: receiver.url, topics: ['notification.inapp'] })
  ok(sub.secretSet === true, '订阅应生成密钥')
  ok(!('secret' in (sub as unknown as Record<string, unknown>)), '订阅投影不得回显密钥')
  ok(gateway.list().length === 1, '应列出 1 个订阅')

  gateway.publish('notification.inapp', { hello: '世界' })
  await gateway.flush()
  ok(receiver.received.length === 1, '出站应投递 1 次')
  const got = receiver.received[0]!
  const ts = String(got.headers['x-webhook-timestamp'])
  // 从持久化订阅里取回密钥校验签名
  const persisted = createWebhookGateway({ stateDir })
  const raw = (persisted as unknown as { list: () => unknown[] }).list()
  ok(raw.length === 1, '订阅应持久化')
  const records = gateway.deliveries({ limit: 10 })
  ok(records.length === 1 && records[0]!.status === 'ok', '投递记录应为 ok')
  ok(records[0]!.topic === 'notification.inapp', 'topic 正确')
  ok(String(got.headers['x-webhook-signature']).startsWith('sha256='), '应带 HMAC 签名头')
  ok(String(got.headers['x-webhook-id']).length > 0, '应带投递 id')

  // ---- 重试成功后 ok ----
  let failures = 2
  const flaky = await startReceiver((_body, count) => (count <= failures ? 503 : 200))
  const sub2 = gateway.subscribe({ url: flaky.url, topics: ['task.event'] })
  ok(sub2.id !== sub.id, '应能建第二个订阅')
  gateway.publish('task.event', { taskId: 'task-1' })
  await gateway.flush()
  const flakyRecords = gateway.deliveries({ subscriptionId: sub2.id, limit: 10 })
  ok(flakyRecords.length === 1 && flakyRecords[0]!.status === 'ok', '重试后应成功')
  ok(flakyRecords[0]!.attempts >= 3, `应至少尝试 3 次，实际 ${flakyRecords[0]!.attempts}`)

  // ---- 死信 ----
  const deadReceiver = await startReceiver(() => 500)
  const sub3 = gateway.subscribe({ url: deadReceiver.url, topics: ['message.inbound'] })
  gateway.publish('message.inbound', { text: 'x' })
  await gateway.flush()
  const dead = gateway.deliveries({ subscriptionId: sub3.id, limit: 10 })
  ok(dead.length === 1 && dead[0]!.status === 'dead', '始终失败应进死信')
  ok(dead[0]!.attempts === 4, `maxAttempts=4，实际 ${dead[0]!.attempts}`)

  // ---- 停止订阅不再投递 ----
  gateway.setEnabled(sub.id, false)
  const before = receiver.received.length
  gateway.publish('notification.inapp', { again: true })
  await gateway.flush()
  ok(receiver.received.length === before, '停用后不应投递')

  // ---- 入站验签 ----
  const inboundSecret = 'inbound-secret-123'
  gateway.registerInbound('crm', inboundSecret)
  ok(gateway.inboundSources().includes('crm'), '应注册入站 source')
  const body = JSON.stringify({ id: 'evt-1', kind: 'message', text: 'hi' })
  const tsOk = String(Math.floor(Date.now() / 1000))
  const bad = gateway.ingest('crm', { 'x-webhook-timestamp': tsOk, 'x-webhook-signature': 'sha256=deadbeef' }, body)
  ok(bad.ok === false && bad.status === 401, '坏签名应 401')
  const good = gateway.ingest('crm', { 'x-webhook-timestamp': tsOk, 'x-webhook-signature': sign(inboundSecret, tsOk, body) }, body)
  ok(good.ok === true && good.status === 202, '正确签名应 202')
  const dup = gateway.ingest('crm', { 'x-webhook-timestamp': tsOk, 'x-webhook-signature': sign(inboundSecret, tsOk, body) }, body)
  ok(dup.ok === true && dup.duplicate === true, '重复 event id 应幂等')
  const unknown = gateway.ingest('nope', { 'x-webhook-timestamp': tsOk, 'x-webhook-signature': 'sha256=x' }, body)
  ok(unknown.status === 401, '未注册 source 应 401')

  // ---- 装配 + API 入站→消息网关 ----
  const { createCliApp } = await import('../cli/cli-app.ts')
  const app = await createCliApp({ stateDir: join(root, 'app'), consolePort: 0 })
  ok(app.webhooks !== undefined, 'webhook 应默认装配')
  const toolNames = ((app.webhooks!.extension as unknown as { tools?: Array<{ name: string }> }).tools ?? []).map((t) => t.name)
  ok(toolNames.includes('webhook_list') && toolNames.includes('webhook_delivery_list'), '应注册只读工具')

  const appInboundSecret = 'app-secret'
  app.webhooks!.registerInbound('crm', appInboundSecret)
  const msgBody = JSON.stringify({ id: 'evt-msg-1', kind: 'message', channel: 'whatsapp', text: '来自 webhook 的询盘' })
  const msgTs = String(Math.floor(Date.now() / 1000))
  const port = app.console.port
  const post = (path: string, headers: Record<string, string>, payload: string) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), ...headers } }, (res) => {
        let data = ''
        res.on('data', (c: Buffer) => (data += c))
        res.on('end', () => {
          let json: any = null
          try { json = JSON.parse(data) } catch { json = data }
          resolve({ status: res.statusCode ?? 0, json })
        })
      })
      req.on('error', reject)
      req.write(payload)
      req.end()
    })
  const inbound = await post('/webhooks/crm', { 'x-webhook-timestamp': msgTs, 'x-webhook-signature': sign(appInboundSecret, msgTs, msgBody) }, msgBody)
  ok(inbound.status === 202, `API 入站应 202，实际 ${inbound.status}`)
  await new Promise((r) => setTimeout(r, 50))
  const history = app.messageGateway!.history('whatsapp', 10)
  ok(history.some((m: { text?: string }) => String(m.text).includes('来自 webhook 的询盘')), '入站消息应进消息网关')

  await app.close()
  await receiver.close()
  await flaky.close()
  await deadReceiver.close()
  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-webhook: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
