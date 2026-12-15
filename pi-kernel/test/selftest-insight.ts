// test/selftest-insight.ts — 业务洞察底座自测（阈值/趋势/停滞/断更/确认/API）
// 运行：npx jiti test/selftest-insight.ts
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInsightEngine } from '../durable/insight-engine.ts'

const root = mkdtempSync(join(tmpdir(), 'pi-kernel-insight-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}
const FIXED = Date.parse('2026-10-24T00:00:00Z')

async function main(): Promise<void> {
  const stateDir = join(root, 'unit')
  const engine = createInsightEngine({
    stateDir,
    now: () => FIXED,
    rules: [
      { id: 'inquiry-drop', name: '询盘下滑', metric: 'inquiries', kind: 'trend', threshold: 20, direction: 'down', windowDays: 14, severity: 'warn' },
      { id: 'stock-low', name: '库存低于阈值', metric: 'stock', kind: 'threshold', threshold: 10, direction: 'gte', windowDays: 7, severity: 'critical' },
      { id: 'price-stagnant', name: '价格停滞', metric: 'price', kind: 'stagnation', threshold: 0, windowDays: 7, severity: 'info' },
      { id: 'ship-missing', name: '发货断更', metric: 'shipments', kind: 'missing', windowDays: 7, severity: 'warn' },
    ],
  })

  engine.addSignals([
    { entity: 'A', metric: 'inquiries', value: 100, at: '2026-10-10T00:00:00Z' },
    { entity: 'A', metric: 'inquiries', value: 80, at: '2026-10-22T00:00:00Z' },
    { entity: 'B', metric: 'stock', value: 5, at: '2026-10-23T00:00:00Z' },
    { entity: 'C', metric: 'price', value: 10, at: '2026-10-20T00:00:00Z' },
    { entity: 'C', metric: 'price', value: 10, at: '2026-10-22T00:00:00Z' },
    { entity: 'D', metric: 'shipments', value: 3, at: '2026-09-01T00:00:00Z' },
  ])

  const insights = engine.list()
  const byRule = (id: string) => insights.filter((i) => i.ruleId === id)
  ok(byRule('inquiry-drop').length === 1, '趋势规则应命中询盘下滑')
  ok(byRule('inquiry-drop')[0]!.deltaPct === -20, `下滑应为 -20%，实际 ${byRule('inquiry-drop')[0]!.deltaPct}`)
  ok(byRule('stock-low')[0]!.severity === 'critical', '阈值规则应为 critical')
  ok(byRule('price-stagnant').length === 1, '停滞规则应命中')
  ok(byRule('ship-missing').length === 1, '断更规则应命中')

  const snap = engine.snapshot()
  ok(snap.signals === 6, '信号数应为 6')
  ok(snap.counts.unacked === insights.length, '未确认数应等于洞察数')

  // 确认
  const target = insights[0]!
  ok(engine.acknowledge(target.id) === true, '确认应成功')
  ok(engine.list().every((i) => i.id !== target.id), '默认列表应排除已确认')
  const withAcked = engine.list({ includeAcked: true })
  ok(withAcked.find((i) => i.id === target.id)?.acknowledged === true, 'includeAcked 应带已确认标记')

  // 规则增删
  const rules = engine.upsertRule({ id: 'custom', name: '自定义', metric: 'orders', kind: 'threshold', threshold: 1, severity: 'warn' })
  ok(rules.some((r) => r.id === 'custom'), '规则应可新增')
  ok(engine.removeRule('custom') === true, '规则应可删除')

  // 回读
  const reloaded = createInsightEngine({
    stateDir,
    now: () => FIXED,
    rules: [
      { id: 'inquiry-drop', name: '询盘下滑', metric: 'inquiries', kind: 'trend', threshold: 20, direction: 'down', windowDays: 14, severity: 'warn' },
      { id: 'stock-low', name: '库存低于阈值', metric: 'stock', kind: 'threshold', threshold: 10, direction: 'gte', windowDays: 7, severity: 'critical' },
      { id: 'price-stagnant', name: '价格停滞', metric: 'price', kind: 'stagnation', threshold: 0, windowDays: 7, severity: 'info' },
      { id: 'ship-missing', name: '发货断更', metric: 'shipments', kind: 'missing', windowDays: 7, severity: 'warn' },
    ],
  })
  ok(reloaded.snapshot().signals === 6, '重启回读信号')
  ok(reloaded.list({ includeAcked: true }).find((i) => i.id === target.id)?.acknowledged === true, '重启回读确认状态')

  // 工具
  const names = ((engine.extension as unknown as { tools?: Array<{ name: string }> }).tools ?? []).map((t) => t.name)
  ok(names.includes('insight_list') && names.includes('insight_rules'), '应注册两个只读工具')

  // API
  const { createCliApp } = await import('../cli/cli-app.ts')
  const app = await createCliApp({ stateDir: join(root, 'app'), consolePort: 0 })
  ok(app.insights !== undefined, '洞察应默认装配')
  const port = app.console.port
  const post = (path: string, body: unknown) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const payload = JSON.stringify(body)
      const req = request({ host: '127.0.0.1', port, path, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } }, (res) => {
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
  const added = await post('/api/insights/signals', { signals: [{ entity: 'A', metric: 'inquiries', value: 40, at: '2026-10-23T00:00:00Z' }] })
  ok(added.status === 202 && added.json.accepted === 1, 'POST signals 应 202')
  const got = await new Promise<{ status: number; json: any }>((resolve, reject) => {
    request({ host: '127.0.0.1', port, path: '/api/insights', method: 'GET' }, (res) => {
      let data = ''
      res.on('data', (c: Buffer) => (data += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(data) }))
    }).on('error', reject).end()
  })
  ok(got.status === 200 && got.json.enabled === true, 'GET /api/insights 应启用')
  ok(got.json.signals >= 1, 'API 应返回信号数')
  await app.close()

  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-insight: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
