// test/selftest-webhook-task.ts — Webhook × 任务：入站建任务 + 任务事件出站
// 运行：npx jiti test/selftest-webhook-task.ts
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createServer, request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'pi-kernel-webhook-task-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}
function sign(secret: string, ts: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')}`
}
function post(port: number, path: string, body: string, headers: Record<string, string>): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers } },
      (res) => {
        let data = ''
        res.on('data', (c: Buffer) => (data += c))
        res.on('end', () => {
          let json: any = null
          try { json = JSON.parse(data) } catch { json = data }
          resolve({ status: res.statusCode ?? 0, json })
        })
      },
    )
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

async function main(): Promise<void> {
  const { createCliApp } = await import('../cli/cli-app.ts')
  const app = await createCliApp({ stateDir: join(root, 'app'), consolePort: 0 })
  const port = app.console.port
  const secret = 'task-inbound-secret'
  app.webhooks!.registerInbound('ops', secret)

  // ---- 入站 webhook → 建任务 ----
  const body = JSON.stringify({ id: 'evt-task-1', kind: 'task', title: '跟进 Ali 的询盘', instructions: '[webhook] 24h 内回复 FOB 报价' })
  const ts = String(Math.floor(Date.now() / 1000))
  const created = await post(port, '/webhooks/ops', body, { 'x-webhook-timestamp': ts, 'x-webhook-signature': sign(secret, ts, body) })
  ok(created.status === 202, `入站任务应 202，实际 ${created.status}`)
  await new Promise((r) => setTimeout(r, 80))
  const tasks = app.taskQueue!.list()
  const task = tasks.find((t) => t.title === '跟进 Ali 的询盘')
  ok(task !== undefined, '应创建任务')
  ok(task?.createdBy === 'host', '任务来源 host')
  ok(task?.instructions.includes('FOB'), '任务指令应保留')

  // 幂等：重复事件不重复建任务
  const dup = await post(port, '/webhooks/ops', body, { 'x-webhook-timestamp': ts, 'x-webhook-signature': sign(secret, ts, body) })
  ok(dup.status === 202 && dup.json?.duplicate === true, '重复事件应幂等')
  await new Promise((r) => setTimeout(r, 50))
  ok(app.taskQueue!.list().filter((t) => t.title === '跟进 Ali 的询盘').length === 1, '幂等不应重复建任务')

  // 坏签名拒绝
  const bad = await post(port, '/webhooks/ops', body, { 'x-webhook-timestamp': ts, 'x-webhook-signature': 'sha256=deadbeef' })
  ok(bad.status === 401, '坏签名应 401')

  // ---- 任务事件 → 出站 webhook ----
  const received: Array<{ headers: Record<string, string | string[] | undefined>; body: string }> = []
  const server = createServer((req, res) => {
    let data = ''
    req.on('data', (c: Buffer) => (data += c))
    req.on('end', () => {
      received.push({ headers: req.headers, body: data })
      res.statusCode = 200
      res.end('ok')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const rport = (server.address() as { port: number }).port
  app.webhooks!.subscribe({ url: `http://127.0.0.1:${rport}/hook`, topics: ['task.event'] })

  app.taskQueue!.create({ title: '出站任务事件', instructions: '用于验证 task.event', createdBy: 'host' })
  await new Promise((r) => setTimeout(r, 100))
  await app.webhooks!.flush()
  ok(received.length >= 1, '应收到任务事件')
  const got = received[received.length - 1]!
  ok(String(got.headers['x-webhook-topic']) === 'task.event', 'topic 应为 task.event')
  const payload = JSON.parse(got.body)
  ok(JSON.stringify(payload).includes('出站任务事件'), '事件体应包含任务标题')

  server.close()
  await app.close()
  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-webhook-task: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
