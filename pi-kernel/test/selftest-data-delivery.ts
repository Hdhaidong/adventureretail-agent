// test/selftest-data-delivery.ts — 数据下达模块自测(dd 系列,SPEC-base-modules-v1 模块③)。
// 覆盖:首轮全量/增量跳过/版本推进/校验失败隔离/串包防护/事件发布/重启恢复/
//       模型工具四件套/cli-app 装配桥接/data_sync 写名单红线(observe 拦截)。
// 不依赖真实网络:fakeFetch 路由表注入(fetchImpl 测试替换位)。
// 运行:npx jiti test/selftest-data-delivery.ts

import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux'
import { createDurableApp } from '../durable/app.ts'
import { createDataDelivery } from '../durable/data-delivery.ts'
import { snapshotLines } from '../durable/datastore.ts'
import { createCliApp } from '../cli/cli-app.ts'
import { createApprovalAudit } from '../extensions/approval-audit.ts'

let passed = 0
let failed = 0
async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn()
    passed++
    console.log(`  ok  ${name}`)
  } catch (error) {
    failed++
    console.error(`FAIL  ${name}\n      ${String(error)}`)
  }
}

const ctx = BACKGROUND_CONTEXT
const TMP_ROOT = join(tmpdir(), 'selftest-data-delivery-tmp')

function freshDir(name: string): string {
  const dir = join(TMP_ROOT, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

function readAuditJsonl(stateDir: string): Array<Record<string, unknown>> {
  const file = join(stateDir, 'audit.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').filter((l) => l.trim().length > 0).map((l) => JSON.parse(l) as Record<string, unknown>)
}

function execEntries(stateDir: string, tool: string): Array<Record<string, unknown>> {
  return readAuditJsonl(stateDir).filter((e) => e.event === 'execution' && e.tool === tool)
}

// ---------------------------------------------------------------------------
// fakeFetch:路由表 + 请求计数(增量/拦截断言依据)
// ---------------------------------------------------------------------------

function fakeFetch() {
  const routes = new Map<string, string>()
  const counts = new Map<string, number>()
  const impl: typeof fetch = async (input) => {
    const url = String(input)
    counts.set(url, (counts.get(url) ?? 0) + 1)
    const body = routes.get(url)
    if (body === undefined) return new Response('not found', { status: 404 })
    return new Response(body)
  }
  return { routes, counts, impl }
}

// ---------------------------------------------------------------------------
// 数据源夹具:catalog 包 v1/v2 manifest + 三文件
// ---------------------------------------------------------------------------

const BASE = 'https://data.example.test/catalog'
const MANIFEST_URL = `${BASE}/manifest.json`
const PRODUCTS_V1 = '{"sku":"A-1","stock":42}'
const PRODUCTS_V2 = '{"sku":"A-1","stock":7}'
const PRICES_V1 = '{"A-1":19.9}'
const META_README = '# catalog 元数据\n商品库 schema:sku/stock;价格库 schema:sku/price'
const CATALOG_SOURCE = { pack: 'catalog', manifestUrl: MANIFEST_URL }

function h(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex')
}

function manifestV1(): string {
  return JSON.stringify({
    pack: 'catalog',
    version: 'v1',
    files: [
      { path: 'products.json', hash: h(PRODUCTS_V1) },
      { path: 'prices.json', hash: h(PRICES_V1) },
    ],
    meta: [{ path: 'README.md', hash: h(META_README) }],
  })
}

function manifestV2(): string {
  return JSON.stringify({
    pack: 'catalog',
    version: 'v2',
    files: [
      { path: 'products.json', hash: h(PRODUCTS_V2) },
      { path: 'prices.json', hash: h(PRICES_V1) },
    ],
    meta: [{ path: 'README.md', hash: h(META_README) }],
  })
}

function seedV1(ff: ReturnType<typeof fakeFetch>): void {
  ff.routes.set(MANIFEST_URL, manifestV1())
  ff.routes.set(`${BASE}/products.json`, PRODUCTS_V1)
  ff.routes.set(`${BASE}/prices.json`, PRICES_V1)
  ff.routes.set(`${BASE}/README.md`, META_README)
}

// ---------------------------------------------------------------------------
// 1-3. 核心下达链:首轮全量 → 增量跳过 → 版本推进(同 dir 同实例,验证状态累积)
// ---------------------------------------------------------------------------

const basicDir = freshDir('dd-basic')
const basicFetch = fakeFetch()
seedV1(basicFetch)
const basicDd = createDataDelivery({ stateDir: basicDir, sources: [CATALOG_SOURCE], fetchImpl: basicFetch.impl })

await test('首轮全量:文件入 raws 内容寻址,meta 落平文件,index 记版本', async () => {
  const r = await basicDd.sync('catalog')
  assert.deepEqual([...r.changed].sort(), ['README.md', 'prices.json', 'products.json'])
  assert.equal(r.unchanged, 0)
  assert.equal(r.failed.length, 0)
  assert.equal(r.version, 'v1')
  // raws 内容寻址:<hash前2>/<hash>,内容原样
  const ph = h(PRODUCTS_V1)
  assert.equal(readFileSync(join(basicDir, 'datastore', 'raws', ph.slice(0, 2), ph), 'utf8'), PRODUCTS_V1)
  // meta 平文件:meta/<pack>/<path>,agent 可直读
  assert.equal(readFileSync(join(basicDir, 'datastore', 'meta', 'catalog', 'README.md'), 'utf8'), META_README)
  // index.json 收尾写入一次,记录包版本
  const index = JSON.parse(readFileSync(join(basicDir, 'datastore', 'index.json'), 'utf8')) as {
    packs: Record<string, { version?: string }>
  }
  assert.equal(index.packs.catalog?.version, 'v1')
})

await test('增量跳过:同 hash 全部 unchanged,零重复下载,快照追加', async () => {
  const r = await basicDd.sync('catalog')
  assert.deepEqual(r.changed, [])
  assert.equal(r.unchanged, 3)
  assert.equal(basicFetch.counts.get(`${BASE}/products.json`), 1, 'products.json 只下载 1 次')
  assert.equal(basicFetch.counts.get(`${BASE}/README.md`), 1, 'meta 零重复下载')
  assert.ok((basicFetch.counts.get(MANIFEST_URL) ?? 0) >= 2, 'manifest 每轮必拉(远端权威清单)')
  assert.equal(snapshotLines(basicDir), 2, '两次 sync 追加两行日级快照')
})

await test('版本推进:check 发现 v2,sync 只更新变更文件,再 check 最新', async () => {
  basicFetch.routes.set(MANIFEST_URL, manifestV2())
  basicFetch.routes.set(`${BASE}/products.json`, PRODUCTS_V2)
  const c1 = await basicDd.check('catalog')
  assert.equal(c1.upToDate, false)
  assert.equal(c1.localVersion, 'v1')
  assert.equal(c1.remoteVersion, 'v2')
  assert.deepEqual(c1.changes, ['products.json'])
  const r = await basicDd.sync('catalog')
  assert.deepEqual(r.changed, ['products.json'])
  assert.equal(r.unchanged, 2)
  assert.equal(r.version, 'v2')
  const c2 = await basicDd.check('catalog')
  assert.equal(c2.upToDate, true)
  // 新内容入库,旧内容寻址留存(版本回退审计依据)
  const ph = h(PRODUCTS_V2)
  assert.equal(readFileSync(join(basicDir, 'datastore', 'raws', ph.slice(0, 2), ph), 'utf8'), PRODUCTS_V2)
})

// ---------------------------------------------------------------------------
// 4. 校验失败隔离:单文件 hash 不匹配进 failed,不阻断整批
// ---------------------------------------------------------------------------

await test('校验失败隔离:hash 不匹配单文件隔离,index 不污染', async () => {
  const dir = freshDir('dd-hashfail')
  const ff = fakeFetch()
  const TAMPERED = '{"sku":"A-1","stock":999}'
  ff.routes.set(MANIFEST_URL, JSON.stringify({
    pack: 'catalog',
    version: 'v1',
    files: [
      { path: 'products.json', hash: h('声明与内容不符') }, // 声明 hash ≠ 实际内容
      { path: 'prices.json', hash: h(PRICES_V1) },
    ],
    meta: [{ path: 'README.md', hash: h(META_README) }],
  }))
  ff.routes.set(`${BASE}/products.json`, TAMPERED)
  ff.routes.set(`${BASE}/prices.json`, PRICES_V1)
  ff.routes.set(`${BASE}/README.md`, META_README)
  const dd = createDataDelivery({ stateDir: dir, sources: [CATALOG_SOURCE], fetchImpl: ff.impl })
  const r = await dd.sync('catalog')
  assert.deepEqual([...r.changed].sort(), ['README.md', 'prices.json'], '正常文件照常入库')
  assert.equal(r.unchanged, 0)
  assert.equal(r.failed.length, 1)
  assert.equal(r.failed[0]?.path, 'products.json')
  assert.match(r.failed[0]?.reason ?? '', /hash 不匹配/)
  // index 只记成功文件,失败文件不污染
  const index = JSON.parse(readFileSync(join(dir, 'datastore', 'index.json'), 'utf8')) as {
    packs: Record<string, { files: Record<string, unknown> }>
  }
  assert.ok(index.packs.catalog?.files['prices.json'], 'prices.json 应入 index')
  assert.ok(!index.packs.catalog?.files['products.json'], '失败文件不应入 index')
})

// ---------------------------------------------------------------------------
// 5. 串包防护 + 未知包
// ---------------------------------------------------------------------------

await test('串包防护:manifest.pack ≠ source.pack 直接抛错,未知包列可用清单', async () => {
  const dir = freshDir('dd-crosspack')
  const ff = fakeFetch()
  ff.routes.set(MANIFEST_URL, JSON.stringify({ pack: 'other-pack', version: 'v1', files: [] }))
  const dd = createDataDelivery({ stateDir: dir, sources: [CATALOG_SOURCE], fetchImpl: ff.impl })
  await assert.rejects(dd.sync('catalog'), /串包/, '串包 manifest 应直接抛错')
  assert.equal(snapshotLines(dir), 0, '抛错不产生快照')
  await assert.rejects(dd.sync('nope'), /未知数据包/, '未知包应抛错并列出已配置清单')
})

// ---------------------------------------------------------------------------
// 6. 事件发布:check/sync 顺序发布,回调抛错不阻断(fail open)
// ---------------------------------------------------------------------------

await test('事件发布:delivery.check/delivery.sync 顺序发布,回调抛错不阻断', async () => {
  const dir = freshDir('dd-events')
  const ff = fakeFetch()
  seedV1(ff)
  const kinds: string[] = []
  const dd = createDataDelivery({
    stateDir: dir,
    sources: [CATALOG_SOURCE],
    fetchImpl: ff.impl,
    onEvent: (event) => {
      kinds.push(event.kind)
      if (event.kind === 'delivery.sync') throw new Error('回调炸了也不阻断')
    },
  })
  await dd.check('catalog')
  await dd.sync('catalog')
  assert.deepEqual(kinds, ['delivery.check', 'delivery.sync'], '事件按链路顺序发布')
  assert.equal(snapshotLines(dir), 1, '回调抛错不影响落盘主流程(fail open)')
})

// ---------------------------------------------------------------------------
// 7. 重启恢复:同 stateDir 重建,index 回读后增量判定命中,零重复下载
// ---------------------------------------------------------------------------

await test('重启恢复:index 回读,重开后增量命中,文件仍只下载 1 次', async () => {
  const dir = freshDir('dd-restart')
  const ff = fakeFetch()
  seedV1(ff)
  const a = createDataDelivery({ stateDir: dir, sources: [CATALOG_SOURCE], fetchImpl: ff.impl })
  await a.sync('catalog')
  assert.equal(ff.counts.get(`${BASE}/products.json`), 1)
  // 重启:同 stateDir 重建(datastore 构造时 loadIndex 回读)
  const b = createDataDelivery({ stateDir: dir, sources: [CATALOG_SOURCE], fetchImpl: ff.impl })
  const r = await b.sync('catalog')
  assert.deepEqual(r.changed, [], '重启后全部增量命中')
  assert.equal(r.unchanged, 3)
  assert.equal(ff.counts.get(`${BASE}/products.json`), 1, '重启不触发重复下载')
})

// ---------------------------------------------------------------------------
// 8. 模型工具四件套:check→sync→meta_list→meta_read 全链路(faux 驱动)
// ---------------------------------------------------------------------------

await test('模型工具:data_manifest_check/data_sync/data_meta_list/data_meta_read 全链路', async () => {
  const dir = freshDir('dd-tools')
  const ff = fakeFetch()
  seedV1(ff)
  const dd = createDataDelivery({ stateDir: dir, sources: [CATALOG_SOURCE], fetchImpl: ff.impl })
  const app = await createDurableApp({ stateDir: dir, extensions: [createApprovalAudit({ stateDir: dir }).extension, dd.extension] })
  assert.ok(app.faux)
  const names = app.registry.snapshot().tools().map((e) => e.tool.name)
  for (const t of ['data_manifest_check', 'data_sync', 'data_meta_list', 'data_meta_read']) {
    assert.ok(names.includes(t), `registry 应含 ${t}`)
  }
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('data_manifest_check', { pack: 'catalog' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage([fauxToolCall('data_sync', { pack: 'catalog' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage([fauxToolCall('data_meta_list', { pack: 'catalog' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage([fauxToolCall('data_meta_read', { pack: 'catalog', path: 'README.md' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('数据已同步,元数据已读'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '检查并同步 catalog 包,读一下元数据' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  for (const t of ['data_manifest_check', 'data_sync', 'data_meta_list', 'data_meta_read']) {
    assert.equal(execEntries(dir, t).length, 1, `${t} 应有 1 条 execution`)
    assert.ok(!execEntries(dir, t)[0]?.isError, `${t} 不应为错误`)
  }
  await app.close()
})

// ---------------------------------------------------------------------------
// 9. cli-app 装配:dataDelivery 暴露 + dataBus topic data.delivery.<pack> 广播
// ---------------------------------------------------------------------------

await test('cli-app 装配:sync 事件经 dataBus 广播到 data.delivery.<pack> topic', async () => {
  const dir = freshDir('dd-brandapp')
  const ff = fakeFetch()
  seedV1(ff)
  const app = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    dataDelivery: { sources: [CATALOG_SOURCE], fetchImpl: ff.impl },
  })
  try {
    const dd = app.dataDelivery
    assert.ok(dd, 'cli-app 应暴露 dataDelivery')
    assert.equal(dd.sources().length, 1, '注入源应生效')
    const topics: Array<{ topic: string; kind: string }> = []
    const unsubscribe = app.capability.dataBus.subscribe('data.delivery.catalog', (m) => {
      topics.push({ topic: m.topic, kind: (m.payload as { kind: string }).kind })
    })
    const r = await dd.sync('catalog')
    assert.equal(r.changed.length, 3)
    assert.deepEqual(topics, [{ topic: 'data.delivery.catalog', kind: 'delivery.sync' }], 'sync 事件应广播到 data.delivery.<pack>(→ SSE 直达 renderer)')
    unsubscribe()
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------
// 10. 写名单红线:observe 模式 data_sync 被拦截(零执行零网络),宿主 API 不受限
// ---------------------------------------------------------------------------

await test('写名单红线:observe 拦截模型 data_sync(零网络),宿主 service API 正常', async () => {
  const dir = freshDir('dd-writetools')
  const ff = fakeFetch()
  seedV1(ff)
  const app = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    dataDelivery: { sources: [CATALOG_SOURCE], fetchImpl: ff.impl },
  })
  try {
    assert.ok(app.faux)
    app.faux.setResponses([
      fauxAssistantMessage([fauxToolCall('data_sync', { pack: 'catalog' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('同步被自治模式拦截'),
    ])
    const sub = await app.root.submit({ type: 'input', content: '同步 catalog' }, ctx)
    const settled = await sub.wait(ctx)
    assert.equal(settled.status, 'done')
    assert.equal(execEntries(dir, 'data_sync').length, 0, 'observe 模式 data_sync 应被拦截(无 execution 审计)')
    assert.equal(ff.counts.get(MANIFEST_URL) ?? 0, 0, '拦截后零网络请求')
    // 宿主 service API 不经自治拦截,直接可用(observe 只拦模型写)
    const dd = app.dataDelivery
    assert.ok(dd)
    const r = await dd.sync('catalog')
    assert.equal(r.changed.length, 3, '宿主 service API 同步正常')
    assert.equal(ff.counts.get(MANIFEST_URL), 1, '宿主同步发起真实拉取')
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------

console.log(`\n${failed === 0 ? '全部通过' : '存在失败'}:${passed} passed, ${failed} failed`)
if (failed > 0) process.exitCode = 1
