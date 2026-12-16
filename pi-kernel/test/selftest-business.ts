// test/selftest-business.ts — 业务清单底座自测（append-only / 回读 / 状态校验 / 事件 / 只读工具）
// 运行：npx jiti test/selftest-business.ts
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBusinessRegistry } from '../durable/business-registry.ts'

const stateDir = mkdtempSync(join(tmpdir(), 'pi-kernel-business-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

const events: Array<{ type: string; line?: { id: string }; id?: string }> = []
const registry = createBusinessRegistry({ stateDir, onEvent: (event) => events.push(event) })

// ---- 登记与查询 ----
const shop = registry.upsert({
  name: '中国制造网 · 供应商店铺',
  domain: '平台运营',
  status: 'active',
  stage: '产品 / 询盘双管线',
  owner: 'mic',
  kpis: [
    { label: '在线产品', value: '3' },
    { label: '今日询盘', value: '5' },
  ],
})
ok(shop.id.startsWith('biz-'), '业务线应有 biz- 前缀 id')
ok(shop.status === 'active', '默认状态 active')
ok(shop.kpis.length === 2, 'KPI 应保留 2 条')
ok(registry.list().length === 1, '应有 1 条业务线')
ok(registry.get(shop.id)?.name.includes('中国制造网'), '按 id 可取回')

const sourcing = registry.upsert({ name: '中国制造网 · 采购寻源', domain: '采购', status: 'planned', owner: 'mic' })
ok(registry.list({ status: 'planned' }).length === 1, 'status 过滤应命中筹备中')
ok(registry.list({ q: '采购' }).length === 1, '关键词过滤应命中采购')

// ---- 更新同一 id 不新增 ----
const updated = registry.upsert({ id: shop.id, name: '中国制造网 · 供应商店铺', status: 'paused', kpis: [{ label: '在线产品', value: '4' }] })
ok(registry.list().length === 2, '按 id upsert 不应新增条目')
ok(updated.status === 'paused', '状态应更新为 paused')
ok(updated.createdAt === shop.createdAt, 'createdAt 应保持不变')
ok(updated.updatedAt >= shop.updatedAt, 'updatedAt 应刷新')

// ---- 校验 ----
assert.throws(() => registry.upsert({ name: '   ' }), /名称不能为空/, '空名称应拒绝')
assert.throws(
  () => registry.upsert({ name: '坏状态', status: 'online' as never }),
  /未知业务状态/,
  '非法状态应拒绝',
)
assert.throws(() => registry.upsert({ name: '坏 KPI', kpis: [{ label: '', value: '1' }] }), /KPI label/, '空 KPI label 应拒绝')

// ---- 快照 ----
const snapshot = registry.snapshot()
ok(snapshot.counts.total === 2, '快照 total=2')
ok(snapshot.counts.active === 0 && snapshot.counts.paused === 1 && snapshot.counts.planned === 1, '快照状态计数')

// ---- 删除 ----
ok(registry.remove(sourcing.id) === true, '删除应成功')
ok(registry.remove(sourcing.id) === false, '重复删除应返回 false')
ok(registry.list().length === 1, '删除后剩 1 条')

// ---- 事件 ----
ok(events.length >= 4, '应捕获 upsert/remove 事件')
ok(events.some((e) => e.type === 'business.upserted'), '应有 business.upserted 事件')
ok(events.some((e) => e.type === 'business.removed'), '应有 business.removed 事件')

// ---- 只读工具 ----
const toolNames = (registry.extension as unknown as { tools?: Array<{ name: string }> }).tools?.map((tool) => tool.name) ?? []
ok(toolNames.includes('business_list'), 'extension 应只暴露 business_list 只读工具')
ok(toolNames.every((name) => name === 'business_list'), '不得暴露任何写工具（写仅宿主/UI）')

// ---- append-only 落盘 + 重启回读 ----
const file = join(stateDir, 'business.jsonl')
const lines = readFileSync(file, 'utf8').split('\n').filter((line) => line.trim())
ok(lines.length === 4, `事件流应有 4 行（2 upsert + 1 update + 1 remove），实际 ${lines.length}`)
const reloaded = createBusinessRegistry({ stateDir })
ok(reloaded.list().length === 1, '重启回读应剩 1 条')
ok(reloaded.get(shop.id)?.status === 'paused', '回读状态应为 paused')

rmSync(stateDir, { recursive: true, force: true })
console.log(`selftest-business: ${passed} 项断言全部通过`)
