// test/selftest-connections.ts — 连接底座自测（登记/状态/健康巡检/回读/API/只读工具）
// 运行：npx jiti test/selftest-connections.ts
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { createConnectionsRegistry } from '../durable/connections-registry.ts'

const stateDir = mkdtempSync(join(tmpdir(), 'pi-kernel-connections-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

function httpJson(port: number, method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers: payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {},
      },
      (res) => {
        let data = ''
        res.on('data', (chunk) => (data += chunk))
        res.on('end', () => {
          let json: any = null
          try { json = JSON.parse(data) } catch { json = data }
          resolve({ status: res.statusCode ?? 0, json })
        })
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

async function main(): Promise<void> {
  // ---- 模块层 ----
  const events: string[] = []
  const registry = createConnectionsRegistry({ stateDir, onEvent: (e) => events.push(e.type) })

  const wa = registry.upsert({ name: 'WhatsApp', kind: 'im', account: 'wa***@example', status: 'connected', healthy: true })
  const wecom = registry.upsert({ name: '企业微信', kind: 'im', status: 'pending' })
  const slack = registry.upsert({ name: 'Slack', kind: 'im', status: 'error', healthy: false })
  ok(wa.id.startsWith('con-'), '连接 id 应有 con- 前缀')
  ok(registry.list().length === 3, '应有 3 个连接')
  ok(registry.list({ status: 'pending' }).length === 1, 'status 过滤命中 1')
  ok(registry.list({ kind: 'im' }).length === 3, 'kind 过滤命中 3')
  ok(registry.list({ q: 'slack' }).length === 1, '关键词过滤命中 Slack')

  // 健康巡检:失败 → error;通过 → connected
  const checked = registry.markChecked(wecom.id, true)
  ok(checked.status === 'connected' && checked.healthy === true, '巡检通过应置 connected/healthy')
  ok(checked.lastCheckAt !== undefined, '应记录 lastCheckAt')
  const broken = registry.markChecked(slack.id, false)
  ok(broken.status === 'error' && broken.healthy === false, '巡检失败应置 error')

  // 校验
  assert.throws(() => registry.upsert({ name: ' ' }), /名称不能为空/)
  assert.throws(() => registry.upsert({ name: 'x', status: 'online' as never }), /未知连接状态/)
  assert.throws(() => registry.upsert({ name: 'x', kind: 'sms' as never }), /未知连接类型/)

  // 快照
  const snap = registry.snapshot()
  ok(snap.counts.total === 3, '快照 total=3')
  ok(snap.counts.connected === 2 && snap.counts.error === 1, '快照 connected=2 / error=1')

  // 只读工具
  const toolNames = ((registry.extension as unknown as { tools?: Array<{ name: string }> }).tools ?? []).map((t) => t.name)
  ok(toolNames.includes('connection_list'), 'extension 应暴露 connection_list')
  ok(toolNames.every((n) => n === 'connection_list'), '不得暴露写工具（写仅宿主/UI）')

  // append-only 落盘 + 回读
  const lines = readFileSync(join(stateDir, 'connections.jsonl'), 'utf8').split('\n').filter((l) => l.trim())
  ok(lines.length === 5, `事件流应有 5 行（3 upsert + 2 checked），实际 ${lines.length}`)
  const reloaded = createConnectionsRegistry({ stateDir })
  ok(reloaded.list().length === 3, '重启回读应剩 3 条')
  ok(reloaded.get(wecom.id)?.status === 'connected', '回读巡检状态应保留')

  // ---- API 层（宿主/UI 写入口） ----
  const { createCliApp } = await import('../cli/cli-app.ts')
  const app = await createCliApp({ stateDir: join(stateDir, 'app'), consolePort: 0 })
  const port = app.console.port
  const created = await httpJson(port, 'POST', '/api/connections', {
    name: 'WhatsApp Business',
    kind: 'im',
    account: 'wa***@business',
    status: 'connected',
    healthy: true,
    scopes: ['messages.read', 'messages.send'],
  })
  ok(created.status === 201 && created.json?.connection?.name === 'WhatsApp Business', 'POST /api/connections 应 201')
  const listed = await httpJson(port, 'GET', '/api/connections')
  ok(listed.status === 200 && listed.json.enabled === true, 'GET /api/connections 应启用')
  ok(listed.json.connections.some((c: { name: string }) => c.name === 'WhatsApp Business'), '列表应包含新连接')
  ok(listed.json.counts.connected >= 1, 'counts 应统计已连接')
  const bad = await httpJson(port, 'POST', '/api/connections', { name: '' })
  ok(bad.status === 400, '空名称应 400')
  await app.close()

  rmSync(stateDir, { recursive: true, force: true })
  console.log(`selftest-connections: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
