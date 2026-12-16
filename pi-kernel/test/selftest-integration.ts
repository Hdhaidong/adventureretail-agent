// test/selftest-integration.ts — 底座补全模块联调集成测试(T4.1)。
// 验证 task-queue / message-gateway / draft-gate / data-delivery 四模块在同一个
// createDurableBrandApp 实例里的跨模块协同:装配冒烟/模块级关闭/跨模块全链路/
// 自治红线/数据到达联动/重启恢复/任务到期→草稿桥接。
// 不依赖真实网络(fakeFetch 路由表注入),不依赖 LLM(faux provider 编排回复)。
// 运行:npx jiti test/selftest-integration.ts

import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux'
import { createCliApp } from '../cli/cli-app.ts'
import type { DraftGate } from '../durable/draft-gate.ts'
import type { MessageGateway } from '../durable/message-gateway.ts'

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
const TMP_ROOT = join(tmpdir(), 'selftest-integration-tmp')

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
// 数据源夹具:catalog 包 v1 manifest + 三文件(与 selftest-data-delivery 同构)
// ---------------------------------------------------------------------------

const BASE = 'https://data.example.test/catalog'
const MANIFEST_URL = `${BASE}/manifest.json`
const PRODUCTS_V1 = '{"sku":"A-1","stock":42}'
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

function seedV1(ff: ReturnType<typeof fakeFetch>): void {
  ff.routes.set(MANIFEST_URL, manifestV1())
  ff.routes.set(`${BASE}/products.json`, PRODUCTS_V1)
  ff.routes.set(`${BASE}/prices.json`, PRICES_V1)
  ff.routes.set(`${BASE}/README.md`, META_README)
}

// ---------------------------------------------------------------------------
// 工具名清单:四模块 13 个模型工具 + 宿主专属操作(人工决策/UI 行为红线)
// ---------------------------------------------------------------------------

const MODULE_TOOLS: Record<string, string[]> = {
  taskQueue: ['task_create', 'task_list', 'task_run', 'task_cancel'],
  messageGateway: ['channel_list', 'channel_history'],
  draftGate: ['draft_scan', 'draft_list', 'draft_show'],
  dataDelivery: ['data_manifest_check', 'data_sync', 'data_meta_list', 'data_meta_read'],
}
const HOST_ONLY_OPS = [
  'draft_approve', 'draft_reject', 'draft_edit', 'draft_deliver',
  'channel_send', 'channel_simulate', 'channel_mark_read',
]

// ---------------------------------------------------------------------------
// a. 全模块装配冒烟:句柄齐备 / 工具在册 / 宿主专属不在册 / 缺省形态 / close 干净
// ---------------------------------------------------------------------------

await test('装配冒烟:四模块句柄齐备,registry 含 13 个模型工具,宿主专属操作不在册,close 干净', async () => {
  const dir = freshDir('it-assembly')
  const app = await createCliApp({ stateDir: dir, consolePort: 0 })
  try {
    // 四模块服务句柄齐备 + 底座既有句柄
    assert.ok(app.taskQueue, '应暴露 taskQueue')
    assert.ok(app.messageGateway, '应暴露 messageGateway')
    assert.ok(app.draftGate, '应暴露 draftGate')
    assert.ok(app.dataDelivery, '应暴露 dataDelivery')
    assert.ok(app.capability, '应暴露 capability')
    assert.ok(app.approval, '应暴露 approval')
    assert.ok(app.consolePort > 0, 'consolePort:0 应由系统分配实际端口')
    // registry 含四模块全部 13 个模型工具
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    for (const group of Object.values(MODULE_TOOLS)) {
      for (const t of group) assert.ok(names.includes(t), `registry 应含 ${t}`)
    }
    // 人工红线:审批四操作/网关收发/标已读是宿主专属,不得注册为模型工具
    for (const t of HOST_ONLY_OPS) {
      assert.ok(!names.includes(t), `registry 不应含 ${t}(人工决策/UI 行为红线)`)
    }
    // 缺省形态:网关三平台 mock 占位,数据下达零源,任务队列/草稿闸门空
    assert.deepEqual(app.messageGateway.channels().map((c) => c.id).sort(), ['slack', 'wecom', 'whatsapp'])
    assert.ok(app.messageGateway.channels().every((c) => c.status === 'mock'), '缺省渠道应为 mock 占位')
    assert.equal(app.dataDelivery.sources().length, 0, '缺省零数据源(零业务红线)')
    assert.equal(app.taskQueue.list().length, 0)
    assert.equal((await app.draftGate.list()).length, 0)
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------
// a'. 模块级关闭:false 关闭粒度(全关 + 单关)
// ---------------------------------------------------------------------------

await test('模块级关闭:四模块全关句柄缺省且工具不注册(底座 capability 工具仍在);单关粒度生效', async () => {
  const dir = freshDir('it-optout')
  const app = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    taskQueue: false,
    messageGateway: false,
    draftGate: false,
    dataDelivery: false,
  })
  try {
    assert.equal(app.taskQueue, undefined, 'taskQueue:false → 句柄缺省')
    assert.equal(app.messageGateway, undefined, 'messageGateway:false → 句柄缺省')
    assert.equal(app.draftGate, undefined, 'draftGate:false → 句柄缺省')
    assert.equal(app.dataDelivery, undefined, 'dataDelivery:false → 句柄缺省')
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    for (const group of Object.values(MODULE_TOOLS)) {
      for (const t of group) assert.ok(!names.includes(t), `全关后 registry 不应含 ${t}`)
    }
    assert.ok(names.includes('data_pull'), '底座 capability 工具不受模块关闭影响')
  } finally {
    await app.close()
  }
  // 单关粒度:仅关 taskQueue,其余三模块照常装配
  const dir2 = freshDir('it-optout-partial')
  const app2 = await createCliApp({ stateDir: dir2, consolePort: 0, taskQueue: false })
  try {
    assert.equal(app2.taskQueue, undefined, '单关 taskQueue → 句柄缺省')
    assert.ok(app2.messageGateway && app2.draftGate && app2.dataDelivery, '未关模块照常装配')
    const names = app2.registry.snapshot().tools().map((e) => e.tool.name)
    for (const t of MODULE_TOOLS.taskQueue) assert.ok(!names.includes(t), `单关后不应含 ${t}`)
    assert.ok(names.includes('channel_list') && names.includes('draft_scan') && names.includes('data_sync'), '未关模块工具照常注册')
  } finally {
    await app2.close()
  }
})

// ---------------------------------------------------------------------------
// b. 跨模块全链路:收件箱注入 → 模型只读编排 → 草稿生成 → 人工批准 →
//    outbox 投递 → 跟进任务 → audit.jsonl 留痕齐全
// ---------------------------------------------------------------------------

await test('跨模块全链路:收件箱注入→模型只读编排→草稿生成→人工批准→outbox 投递→跟进任务→audit 留痕齐全', async () => {
  const dir = freshDir('it-e2e')
  const app = await createCliApp({ stateDir: dir, consolePort: 0 })
  try {
    const gateway = app.messageGateway!
    const gate = app.draftGate!
    const queue = app.taskQueue!
    // ① 宿主注入客户咨询(渠道侧)
    gateway.simulateInbound('whatsapp', '您好,想咨询 LED 台灯的库存和报价', '+8613800001234')
    assert.equal(gateway.unread('whatsapp'), 1, '注入后应有 1 条未读')
    // ② 宿主注册草稿生成器:跨模块读收件箱最新入站,渲染跟进回复(等人工审)
    gate.registerGenerator('crm.followup', () => {
      const inbound = gateway.history('whatsapp').filter((m) => m.direction === 'in')
      const last = inbound.at(-1)!
      return [{
        kind: 'crm.followup',
        channel: 'whatsapp',
        to: last.peer,
        body: `收到您的咨询「${last.text}」,LED 台灯现货充足,报价单稍后发出`,
        variables: {},
        source: { ruleId: 'whatsapp-autoreply' },
      }]
    })
    // ③ faux 模型编排:列渠道 → 读收件箱(只读) → 扫描生成草稿 → 建跟进任务(手动)
    assert.ok(app.faux)
    app.faux.setResponses([
      fauxAssistantMessage([fauxToolCall('channel_list', {})], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('channel_history', { channel: 'whatsapp' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('draft_scan', { kind: 'crm.followup' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('task_create', { title: '跟进:LED 台灯报价', instructions: '人工复核草稿并发送报价单' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('已读客户咨询,生成跟进草稿待审,并建了跟进任务'),
    ])
    const sub = await app.root.submit({ type: 'input', content: '处理一下 WhatsApp 的新咨询' }, ctx)
    const settled = await sub.wait(ctx)
    assert.equal(settled.status, 'done')
    // ④ 模型只读不推进水位线;四工具各执行一次且无错误(audit 留痕齐全)
    assert.equal(gateway.unread('whatsapp'), 1, '模型 channel_history 只读,不推进已读水位线')
    for (const t of ['channel_list', 'channel_history', 'draft_scan', 'task_create']) {
      assert.equal(execEntries(dir, t).length, 1, `${t} 应有 1 条 execution 留痕`)
      assert.ok(!execEntries(dir, t)[0]?.isError, `${t} 不应为错误`)
    }
    assert.equal(readAuditJsonl(dir).filter((e) => e.event === 'execution').length, 4, '本轮会话共 4 次工具执行,审计一条不缺')
    // ⑤ 草稿已生成待审:回复对象正是收件箱里的客户(跨模块数据贯通)
    const pending = await gate.list({ status: 'pending' })
    assert.equal(pending.length, 1, '应生成 1 条待审草稿')
    const draft = pending[0]!
    assert.equal(draft.rendered.to, '+8613800001234', '草稿收件人来自收件箱客户 peer(跨模块贯通)')
    assert.ok(draft.rendered.body.includes('LED 台灯'), '草稿正文应引用客户咨询内容')
    // ⑥ 宿主人工批准 → 经 outbox 唯一入口投递
    const approved = await gate.approve(draft.id, 'haydon')
    assert.equal(approved.status, 'approved')
    const sent = await gate.deliver(draft.id)
    assert.equal(sent.status, 'sent')
    const outbox = readdirSync(join(dir, 'outbox'))
    assert.equal(outbox.length, 1, 'outbox 应落盘 1 个投递记录')
    const record = JSON.parse(readFileSync(join(dir, 'outbox', outbox[0]!), 'utf8')) as Record<string, unknown>
    assert.equal(record.draftId, draft.id)
    assert.equal(record.channel, 'whatsapp')
    assert.equal(record.to, '+8613800001234')
    assert.equal(record.mock, true, 'MOCK 标记(不真发)')
    // ⑦ 跟进任务经模型工具入队(无 schedule = 手动任务,待人工执行)
    const followup = queue.list().find((t) => t.title === '跟进:LED 台灯报价')
    assert.ok(followup, '跟进任务应已入队')
    assert.equal(followup.schedule, null, '无 schedule = 手动任务,不自动触发')
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------
// c. 自治红线联调:默认 observe 下模型调 data_sync 被拦截(零网络/零 execution),
//    只读工具与草稿生成工具放行
// ---------------------------------------------------------------------------

await test('自治红线联调:observe 拦截模型 data_sync(零网络零 execution),只读工具与草稿生成放行', async () => {
  const dir = freshDir('it-autonomy')
  const ff = fakeFetch()
  seedV1(ff)
  const app = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    dataDelivery: { sources: [CATALOG_SOURCE], fetchImpl: ff.impl },
  })
  try {
    // 宿主注册草稿生成器(验证草稿生成工具不在写名单,observe 放行)
    app.draftGate!.registerGenerator('crm.followup', () => [
      { kind: 'crm.followup', channel: 'email', to: 'tom@x.com', subject: 'Hi Tom', body: '你好 Tom', variables: {}, source: { ruleId: 'r1' } },
    ])
    // faux 编排:列渠道(读) → data_sync(写,应拦) → 查新版本(读) → 生成草稿(放行)
    assert.ok(app.faux)
    app.faux.setResponses([
      fauxAssistantMessage([fauxToolCall('channel_list', {})], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('data_sync', { pack: 'catalog' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('data_manifest_check', { pack: 'catalog' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('draft_scan', { kind: 'crm.followup' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('同步被自治拦截,只完成只读检查与草稿生成'),
    ])
    const sub = await app.root.submit({ type: 'input', content: '同步 catalog 并处理草稿' }, ctx)
    const settled = await sub.wait(ctx)
    assert.equal(settled.status, 'done')
    // 写工具被拦:零 execution 审计 + 零文件下载(data_sync 未发起任何拉取)
    assert.equal(execEntries(dir, 'data_sync').length, 0, 'observe 模式 data_sync 应被拦截(无 execution 审计)')
    assert.equal(ff.counts.get(`${BASE}/products.json`) ?? 0, 0, '拦截后零文件下载')
    // 只读工具放行:各 1 条 execution 且无错误
    for (const t of ['channel_list', 'data_manifest_check', 'draft_scan']) {
      assert.equal(execEntries(dir, t).length, 1, `${t} 应放行并留 1 条 execution`)
      assert.ok(!execEntries(dir, t)[0]?.isError, `${t} 不应为错误`)
    }
    // manifest 仅被 data_manifest_check 拉 1 次(data_sync 被拦未拉)
    assert.equal(ff.counts.get(MANIFEST_URL), 1, 'manifest 仅被只读检查拉取 1 次')
    // 草稿生成放行且成功入队待审
    const pending = await app.draftGate!.list({ status: 'pending' })
    assert.equal(pending.length, 1, 'draft_scan 不在写名单,草稿应已生成待审')
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------
// d. 数据到达联动:宿主 sync 后 data.delivery.<pack> 事件经 dataBus 广播,
//    事件回调中建跟进任务(数据到达 → 跟进任务),task.queue 事件链贯通
// ---------------------------------------------------------------------------

await test('数据到达联动:data.delivery.<pack> 事件回调建跟进任务,task.queue 事件链贯通', async () => {
  const dir = freshDir('it-data-event')
  const ff = fakeFetch()
  seedV1(ff)
  const app = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    dataDelivery: { sources: [CATALOG_SOURCE], fetchImpl: ff.impl },
  })
  try {
    const dataEvents: Array<{ kind: string; pack: string; version: string }> = []
    const unsubscribeData = app.capability.dataBus.subscribe('data.delivery.catalog', (m) => {
      const evt = m.payload as { kind: string; pack: string; version: string }
      dataEvents.push(evt)
      // 数据到达 → 跟进任务(跨模块联动:宿主在事件回调里建任务)
      if (evt.kind === 'delivery.sync') {
        app.taskQueue!.create({ title: `catalog 数据到达跟进(v${evt.version})`, instructions: '核对本轮变更并复盘' })
      }
    })
    const taskEvents: string[] = []
    const unsubscribeTask = app.capability.dataBus.subscribe('task.queue', (m) => {
      taskEvents.push((m.payload as { kind: string }).kind)
    })
    // 宿主发起同步:三文件入库,事件应广播且回调建任务
    const r = await app.dataDelivery!.sync('catalog')
    assert.equal(r.changed.length, 3)
    assert.equal(r.version, 'v1')
    assert.equal(dataEvents.length, 1, 'sync 事件应广播到 data.delivery.<pack>')
    assert.equal(dataEvents[0]!.kind, 'delivery.sync')
    assert.equal(dataEvents[0]!.version, 'v1')
    const followup = app.taskQueue!.list().find((t) => t.title.startsWith('catalog 数据到达跟进'))
    assert.ok(followup, '数据到达事件回调应建跟进任务')
    assert.equal(followup.status, 'pending', '跟进任务待人工执行')
    assert.deepEqual(taskEvents, ['task.created'], '任务创建事件应广播到 task.queue topic')
    unsubscribeData()
    unsubscribeTask()
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------
// e. 重启恢复联调:close 后重开同 stateDir,四模块状态全部恢复
//    (任务列表/收件箱与水位线/待审草稿/datastore index)
// ---------------------------------------------------------------------------

await test('重启恢复联调:重开同 stateDir,任务/收件箱水位线/待审草稿/datastore index 全部恢复', async () => {
  const dir = freshDir('it-restart')
  const ff = fakeFetch()
  seedV1(ff)
  const app1 = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    dataDelivery: { sources: [CATALOG_SOURCE], fetchImpl: ff.impl },
  })
  try {
    // 任务:手动跟进任务
    app1.taskQueue!.create({ title: '重启后应恢复的任务', instructions: '人工跟进' })
    // 收件箱:一条已读 + 一条未读(水位线在中间)
    app1.messageGateway!.simulateInbound('whatsapp', '重启前已读消息', '+8613800001234')
    app1.messageGateway!.markRead('whatsapp')
    app1.messageGateway!.simulateInbound('whatsapp', '重启后应仍为未读', '+8613800001234')
    // 草稿:生成 1 条待审
    app1.draftGate!.registerGenerator('crm.followup', () => [
      { kind: 'crm.followup', channel: 'whatsapp', to: '+8613800001234', body: '重启前生成的待审草稿', variables: {}, source: { ruleId: 'r1' } },
    ])
    const [draftBefore] = await app1.draftGate!.scan('crm.followup')
    assert.ok(draftBefore, '重启前应生成 1 条待审草稿')
    // 数据:首轮全量入库
    const sync1 = await app1.dataDelivery!.sync('catalog')
    assert.equal(sync1.changed.length, 3)
    assert.equal(ff.counts.get(`${BASE}/products.json`), 1)
  } finally {
    await app1.close()
  }
  // 重启:同 stateDir 重开,四模块状态全部恢复
  const app2 = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    dataDelivery: { sources: [CATALOG_SOURCE], fetchImpl: ff.impl },
  })
  try {
    // 任务恢复
    const task = app2.taskQueue!.list().find((t) => t.title === '重启后应恢复的任务')
    assert.ok(task, '任务应跨重启恢复')
    assert.equal(task.status, 'pending', '恢复后仍为 pending')
    // 收件箱恢复:历史 2 条,水位线恢复后未读仍 1
    assert.equal(app2.messageGateway!.history('whatsapp').length, 2, '收件箱历史应跨重启恢复')
    assert.equal(app2.messageGateway!.unread('whatsapp'), 1, '已读水位线应跨重启恢复')
    // 待审草稿恢复
    const pending = await app2.draftGate!.list({ status: 'pending' })
    assert.equal(pending.length, 1, '待审草稿应跨重启恢复')
    assert.equal(pending[0]!.rendered.body, '重启前生成的待审草稿', '草稿正文应原样恢复')
    // datastore index 恢复:重开后增量命中,零重复下载
    const sync2 = await app2.dataDelivery!.sync('catalog')
    assert.deepEqual(sync2.changed, [], 'index 回读后增量命中')
    assert.equal(sync2.unchanged, 3)
    assert.equal(ff.counts.get(`${BASE}/products.json`), 1, '重启不触发重复下载')
    // 恢复出的草稿仍可走人工链路:批准 → 投递 → outbox
    const approved = await app2.draftGate!.approve(pending[0]!.id, 'haydon')
    assert.equal(approved.status, 'approved')
    const sent = await app2.draftGate!.deliver(pending[0]!.id)
    assert.equal(sent.status, 'sent')
    assert.equal(readdirSync(join(dir, 'outbox')).length, 1, '重启后人工链路仍可投递出 outbox')
  } finally {
    await app2.close()
  }
})

// ---------------------------------------------------------------------------
// f. 任务到期→草稿桥接:任务 executor 调 draft-gate scan,生成器跨模块读收件箱,
//    dataBus 双 topic 事件齐发,人工批准后 outbox 投递
// ---------------------------------------------------------------------------

await test('任务到期→草稿桥接:executor 调 scan 读收件箱生成草稿,dataBus 双 topic 事件齐发,人工闭环出 outbox', async () => {
  const dir = freshDir('it-task-draft-bridge')
  // executor 在装配时传入,经闭包句柄桥接装配后才存在的 draftGate/messageGateway
  let gateRef: DraftGate | undefined
  let gatewayRef: MessageGateway | undefined
  const app = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    taskQueue: {
      intervalMs: 3_600_000, // 本测手动 tick 驱动,后台 timer 推远防竞争
      executor: async () => {
        await gateRef?.scan('crm.followup')
        return { status: 'ok', output: '草稿已生成待审' }
      },
    },
  })
  try {
    gateRef = app.draftGate
    gatewayRef = app.messageGateway
    const gateway = app.messageGateway!
    const gate = app.draftGate!
    const queue = app.taskQueue!
    // 客户咨询先入收件箱(任务到期时生成器跨模块读它)
    gateway.simulateInbound('whatsapp', '请问报价单什么时候发?', '+8613800001234')
    gate.registerGenerator('crm.followup', () => {
      const inbound = gatewayRef!.history('whatsapp').filter((m) => m.direction === 'in')
      const last = inbound.at(-1)!
      return [{
        kind: 'crm.followup',
        channel: 'whatsapp',
        to: last.peer,
        body: `定时跟进:关于「${last.text}」,报价单今日发出`,
        variables: {},
        source: { ruleId: 'task-bridge' },
      }]
    })
    // 订阅双 topic:任务链路事件 + 草稿入队事件
    const draftKinds: string[] = []
    const unsubscribeDraft = app.capability.dataBus.subscribe('draft.gate', (m) => {
      draftKinds.push((m.payload as { kind: string }).kind)
    })
    const taskKinds: string[] = []
    const unsubscribeTask = app.capability.dataBus.subscribe('task.queue', (m) => {
      taskKinds.push((m.payload as { kind: string }).kind)
    })
    // 过期单次任务:tick 手动触发(catchup),executor 经 scan 生成草稿
    const past = new Date(Date.now() - 60_000).toISOString()
    const task = queue.create({ title: '定时跟进扫描', instructions: '扫描收件箱生成跟进草稿', schedule: { kind: 'once', at: past } })
    const runs = await queue.tick(new Date())
    assert.equal(runs.length, 1, '应触发 1 次运行')
    assert.equal(runs[0]?.trigger, 'catchup', 'nextRunAt 早于进程启动应判 catchup')
    assert.equal(runs[0]?.status, 'ok')
    const after = queue.get(task.id)
    assert.ok(after)
    assert.equal(after.status, 'done', 'once 任务成功即完成')
    // 桥接产物:草稿已生成待审,收件人正是收件箱客户(三模块数据贯通)
    const pending = await gate.list({ status: 'pending' })
    assert.equal(pending.length, 1, 'executor 应经 scan 生成 1 条待审草稿')
    assert.equal(pending[0]!.rendered.to, '+8613800001234', '草稿收件人来自收件箱客户 peer')
    assert.ok(pending[0]!.rendered.body.includes('报价单什么时候发?'), '草稿正文应引用收件箱原文')
    // dataBus 双 topic 事件齐发(任务链路 5 事件 + 草稿入队 1 事件)
    assert.deepEqual(draftKinds, ['draft.created'], 'draft.gate topic 应广播 draft.created')
    assert.deepEqual(taskKinds, ['task.created', 'task.updated', 'run.started', 'run.finished', 'task.updated'], 'task.queue topic 应按链路广播事件')
    // 人工闭环:批准 → 投递 → outbox
    await gate.approve(pending[0]!.id, 'haydon')
    const sent = await gate.deliver(pending[0]!.id)
    assert.equal(sent.status, 'sent')
    assert.equal(readdirSync(join(dir, 'outbox')).length, 1, '人工闭环应投递出 outbox')
    unsubscribeDraft()
    unsubscribeTask()
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------

console.log(`\n${failed === 0 ? '全部通过' : '存在失败'}:${passed} passed, ${failed} failed`)
if (failed > 0) process.exitCode = 1
