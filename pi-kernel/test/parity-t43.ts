// test/parity-t43.ts — pi-kernel 底座「宣发前置对标测试」(任务 T4.3,产品化流程要求:
// 测试对标竞品通过后方可宣发)。
// 三组语义对标(语义对标,不是复刻实现):
//   A 组 = Qoder(qode 云端 agent,docs.qoder.com)任务管理语义:
//         对话即任务/查找聚焦继续/失败自动修复/中断自动恢复/schedules 自动运行/
//         并行多任务+面板实时追踪/交付清单留痕。
//   B 组 = n8n inbox + OpenWorker(消息网关语义):
//         多渠道入站归一/已读未读水位线/渠道目录/入站事件联动/未知渠道差异。
//   C 组 = DataWeave(数据下达语义):
//         v1 manifest 全量入库/v2 增量零重复下载/meta 元数据层 agent 直读/重启恢复。
// 已知语义差异(如实断言,注释标注):
//   - 未知渠道:pi-kernel 抛错拒绝(不静默死信) vs OpenWorker unrouted.json 隔离留痕(不丢弃)。
//   - 入站事件总线 topic 实现为 channels.inbox(任务规格中 channel.in.* 的实际落地名)。
//   - messageId 幂等去重:当前 message-gateway 实现无 messageId API,对标映射为
//     seq 全局单调递增 + 重启回读重建不重复 + 水位线天然幂等不漂移(B 组覆盖)。
// pi-kernel 超集项(Qoder 无对应公开语义,注释注明):
//   - task_cancel 主动取消(Qoder 仅归档)。
//   - quarantined 失败隔离(连续失败轮数阈值,默认 3)。
//   - 中断不计失败(崩溃恢复 attempts 不计,重启不是失败)。
// 不依赖真实网络(fakeFetch 路由表注入),不依赖真实 LLM(faux provider 编排回复)。
// 运行:npx jiti test/parity-t43.ts

import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux'
import { createTaskQueue } from '../durable/task-queue.ts'
import type { QueuedTask } from '../durable/task-queue.ts'
import { createMessageGateway } from '../durable/message-gateway.ts'
import { createDataDelivery } from '../durable/data-delivery.ts'
import { createCliApp } from '../cli/cli-app.ts'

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
const TMP_ROOT = join(tmpdir(), 'parity-t43-tmp')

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

/** 读 tasks.jsonl 事件流(每步落盘的交付清单留痕) */
function readTasksJsonl(stateDir: string): Array<Record<string, unknown>> {
  const file = join(stateDir, 'tasks.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').filter((l) => l.trim().length > 0).map((l) => JSON.parse(l) as Record<string, unknown>)
}

// ---------------------------------------------------------------------------
// fakeFetch:路由表 + 请求计数(增量/零重复下载断言依据)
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
// 数据源夹具:catalog 包 v1/v2 manifest + 三文件(C 组 DataWeave 对标用)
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

// ===========================================================================
// A 组 = Qoder 任务管理语义(docs.qoder.com 公开语义锚点,7 项)
// ===========================================================================

// 锚点①「对话即任务」:任务为持久化记录,有完整生命周期状态流转
// → 对照 TaskRecord 状态机(pending→running→done)+ tasks.jsonl 事件流每步落盘留痕。
// 锚点⑦「任务完成后交付清单留痕」→ 对照事件流快照可回放(running/done 每步快照入流)。
await test('A1 对话即任务:生命周期状态机流转,事件流每步落盘留痕可回放', async () => {
  const dir = freshDir('pt-a1')
  const q = createTaskQueue({ stateDir: dir, intervalMs: 0 })
  const t = q.create({ title: '整理品牌周报', instructions: '汇总本周数据', schedule: { kind: 'once', at: new Date().toISOString() } })
  assert.equal(t.status, 'pending', '创建即 pending')
  // 到期执行:once 任务成功即完成(完整生命周期闭合)
  const runs = await q.tick(new Date(Date.now() + 1_000))
  assert.equal(runs.length, 1)
  assert.equal(runs[0]!.status, 'ok')
  const after = q.get(t.id)!
  assert.equal(after.status, 'done', 'once 任务成功即 done')
  assert.equal(after.runCount, 1)
  assert.equal(after.lastStatus, 'ok')
  // 交付清单留痕:事件流按序落盘,生命周期每步一条不缺
  const events = readTasksJsonl(dir)
  assert.deepEqual(events.map((e) => e.kind), ['task.created', 'task.updated', 'run.started', 'run.finished', 'task.updated'])
  assert.equal((events[1]!.task as QueuedTask).status, 'running', '执行中快照留痕')
  assert.equal((events[4]!.task as QueuedTask).status, 'done', '完成快照留痕')
})

// 锚点②「任务查找/聚焦/继续/归档/恢复」(左侧栏管理路径)
// → 对照 task_list 查询 + get 聚焦 + task_run 手动执行/重试恢复。
await test('A2 查找/聚焦/继续/恢复:task_list 全量查询,get 聚焦,failed 任务手动重试恢复执行', async () => {
  const dir = freshDir('pt-a2')
  let calls = 0
  const q = createTaskQueue({
    stateDir: dir,
    intervalMs: 0,
    maxAttempts: 1, // 单轮即耗尽,快速进入 failed
    executor: () => {
      calls++
      return calls === 1 ? { status: 'error', error: '首轮失败' } : { status: 'ok', output: '重试成功' }
    },
  })
  const a = q.create({ title: '手动跟进任务', instructions: '仅手动执行' })
  const b = q.create({ title: '一次性对账任务', instructions: '对账', schedule: { kind: 'once', at: new Date().toISOString() } })
  // 查找:task_list 语义(全量)
  assert.equal(q.list().length, 2)
  assert.deepEqual(q.list().map((t) => t.id).sort(), [a.id, b.id].sort())
  // 聚焦:get 单查
  assert.equal(q.get(b.id)!.title, '一次性对账任务')
  // 首轮失败(手动任务不自动执行,只有到期任务被拾取)
  const r1 = await q.tick(new Date())
  assert.equal(r1.length, 1, '手动任务无 schedule,不被自动拾取')
  assert.equal(q.get(b.id)!.status, 'failed', 'once 失败保留 failed 供手动重试')
  // 继续/恢复:task_run 手动重试(trigger=manual),失败任务恢复执行并成功
  const r2 = await q.runNow(b.id)
  assert.equal(r2.trigger, 'manual')
  assert.equal(r2.status, 'ok')
  assert.equal(q.get(b.id)!.status, 'done')
  assert.equal(q.get(b.id)!.runCount, 2)
  // 手动任务经 task_run 触发执行
  const r3 = await q.runNow(a.id)
  assert.equal(r3.trigger, 'manual')
  assert.equal(r3.status, 'ok')
})

// 锚点③「长程任务失败自动修复」(self-repair on failure)
// → 对照 attempts 计数/失败重试/成功后 attempts 与 failStreak 清零。
await test('A3 失败自动修复:error 计入 attempts 排期重试,修复成功后失败记账清零', async () => {
  const dir = freshDir('pt-a3')
  let calls = 0
  const q = createTaskQueue({
    stateDir: dir,
    intervalMs: 0,
    executor: () => {
      calls++
      return calls === 1 ? { status: 'error', error: '瞬时故障' } : { status: 'ok', output: '自愈成功' }
    },
  })
  const t = q.create({ title: '库存同步', instructions: '同步库存', schedule: { kind: 'once', at: new Date().toISOString() } })
  // 第 1 次:失败 → attempts=1,回 pending 并排 retryAt 重试(未耗尽不判失败轮)
  await q.tick(new Date())
  let x = q.get(t.id)!
  assert.equal(x.attempts, 1, '失败计入 attempts')
  assert.equal(x.status, 'pending', '未耗尽回 pending 等重试')
  assert.ok(x.retryAt, '失败后排定重试时刻 retryAt')
  assert.equal(x.lastStatus, 'error')
  // 推进时间越过 retryAt → 自动重试成功 → 失败记账清零(修复完成)
  await q.tick(new Date(Date.now() + 120_000))
  x = q.get(t.id)!
  assert.equal(x.status, 'done')
  assert.equal(x.runCount, 2)
  assert.equal(x.attempts, 0, '成功后 attempts 清零')
  assert.equal(x.failStreak, 0, '成功后 failStreak 清零')
  assert.equal(x.lastError, undefined, '成功后清除错误记录')
})

// 锚点④「中断自动恢复」(数小时任务中断后自动恢复)
// → 对照崩溃恢复:回读事件流,running→pending;中断不计失败(attempts 不计);
//   到期任务重启后补跑(catchup),不要求原会话在线。
await test('A4 中断自动恢复:running 中断回读置回 pending,attempts 不计失败,重启补跑完成', async () => {
  const dir = freshDir('pt-a4')
  // 实例 1:创建到期任务,手工落盘「执行中崩溃」现场(task.updated(running) + run.started 无 finished)
  const q1 = createTaskQueue({ stateDir: dir, intervalMs: 0, executor: () => ({ status: 'ok', output: '补跑成功' }) })
  const t = q1.create({ title: '崩溃前任务', instructions: '数小时长任务', schedule: { kind: 'once', at: new Date(Date.now() - 3_600_000).toISOString() } })
  const crashTime = new Date().toISOString()
  const runningSnapshot: QueuedTask = { ...t, status: 'running', runCount: t.runCount + 1 }
  const file = join(dir, 'tasks.jsonl')
  appendFileSync(file, `${JSON.stringify({ time: crashTime, kind: 'task.updated', task: runningSnapshot })}\n`, 'utf8')
  appendFileSync(file, `${JSON.stringify({ time: crashTime, kind: 'run.started', run: { runId: 'r-99', taskId: t.id, trigger: 'schedule', startedAt: crashTime, finishedAt: null, status: null } })}\n`, 'utf8')
  // 实例 2:重启回读 → 崩溃恢复(running→pending,中断不计失败)
  const q2 = createTaskQueue({ stateDir: dir, intervalMs: 0, executor: () => ({ status: 'ok', output: '补跑成功' }) })
  assert.equal(q2.recoveredCount, 1, '应恢复 1 个中断任务')
  const recovered = q2.get(t.id)!
  assert.equal(recovered.status, 'pending', '中断任务回读置回 pending')
  assert.equal(recovered.attempts, 0, '中断不计失败(重启不是失败,attempts 不计)')
  // 重启补跑:到期任务被 tick 拾取(nextRunAt 早于进程启动 → catchup 补跑)
  const runs = await q2.tick(new Date())
  assert.equal(runs.length, 1)
  assert.equal(runs[0]!.trigger, 'catchup', '错过的调度重启后补跑,不要求原会话在线')
  assert.equal(runs[0]!.status, 'ok')
  assert.equal(q2.get(t.id)!.status, 'done', '中断任务恢复执行并完成')
})

// 锚点⑥「schedules 语义」:描述任务+时机 → 创建 schedule → 自动运行
// → 对照 once 任务 start 调度循环自动拾取 + cron 任务成功后 nextRunAt 推进(周期重排)。
await test('A5 schedules:once 到期被 start 调度循环自动拾取,cron 成功后 nextRunAt 推进重排', async () => {
  const dir = freshDir('pt-a5')
  let runs = 0
  const q = createTaskQueue({
    stateDir: dir,
    intervalMs: 0, // 本测手动驱动,不自动轮询
    executor: () => {
      runs++
      return { status: 'ok', output: `第${runs}次执行` }
    },
  })
  // once 任务(时机=过去) → start(20ms) 调度循环应自动拾取执行(不需要任何会话在线)
  const past = new Date(Date.now() - 60_000).toISOString()
  const once = q.create({ title: '每日晨报', instructions: '生成晨报', schedule: { kind: 'once', at: past } })
  q.start(20)
  await new Promise((resolve) => setTimeout(resolve, 250))
  q.stop()
  const onceAfter = q.get(once.id)!
  assert.equal(onceAfter.status, 'done', 'start 调度循环自动拾取到期 once 任务')
  assert.equal(onceAfter.runCount, 1)
  // cron 任务:成功后 nextRunAt 推进到本次触发之后(周期重排,等下一轮)
  const cron = q.create({ title: '每分钟巡检', instructions: '巡检', schedule: { kind: 'cron', cron: '* * * * *' } })
  const later = new Date(Date.now() + 90_000)
  const rs = await q.tick(later)
  assert.equal(rs.length, 1)
  assert.equal(rs[0]!.status, 'ok')
  const c = q.get(cron.id)!
  assert.equal(c.status, 'pending', 'cron 任务成功后回 pending 等下一轮')
  const next = Date.parse(c.nextRunAt!)
  assert.ok(next > later.getTime(), 'nextRunAt 应推进到本次触发时刻之后')
  assert.ok(next - later.getTime() <= 61_000, '推进幅度不超过一个 cron 周期')
})

// pi-kernel 超集项(Qoder 无对应公开语义):quarantined 失败隔离阈值 + task_cancel 主动取消。
// Qoder 仅提供归档,无主动取消与失败隔离的公开语义 —— 如实标注为超集。
await test('A6 超集项:连续失败轮数达阈值 quarantined 隔离停止调度,task_cancel 主动取消', async () => {
  const dir = freshDir('pt-a6')
  const q = createTaskQueue({
    stateDir: dir,
    intervalMs: 0,
    maxAttempts: 1, // 单轮 1 次即耗尽
    quarantineAfterRounds: 2, // 连续 2 轮全败即隔离
    executor: () => ({ status: 'error', error: '持续故障' }),
  })
  // cron 任务连续失败轮数达到阈值 → quarantined(隔离后不再调度)
  const t = q.create({ title: '死信巡检', instructions: '持续失败的任务', schedule: { kind: 'cron', cron: '* * * * *' } })
  const base = Date.now()
  await q.tick(new Date(base + 120_000)) // 第 1 轮全败:failStreak=1,未达阈值回 pending 重排
  let x = q.get(t.id)!
  assert.equal(x.failStreak, 1)
  assert.equal(x.status, 'pending', '未达隔离阈值回 pending 重排下一轮')
  await q.tick(new Date(base + 240_000)) // 第 2 轮全败:failStreak=2 ≥ 阈值 → 隔离
  x = q.get(t.id)!
  assert.equal(x.status, 'quarantined', '连续失败轮数达阈值应隔离')
  assert.equal(x.nextRunAt, null, '隔离后不再调度')
  const r3 = await q.tick(new Date(base + 360_000))
  assert.equal(r3.length, 0, '隔离任务不再被拾取')
  // task_cancel 主动取消(pi-kernel 超集:Qoder 仅归档,无主动取消公开语义)
  const m = q.create({ title: '废弃任务', instructions: '不再需要' })
  const cancelled = q.cancel(m.id)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(q.get(m.id)!.status, 'cancelled')
  const r4 = await q.tick(new Date())
  assert.equal(r4.length, 0, '已取消任务不再被拾取')
})

// 锚点⑤「并行多任务 + 统一面板实时追踪」+ 锚点⑦「交付清单留痕(audit.jsonl)」
// → 对照一次 tick 并行执行多任务 + task.queue 总线事件链实时广播 +
//   模型工具 task_create/task_list/task_run 的 audit.jsonl execution 留痕。
await test('A7 并行多任务+面板追踪:一次 tick 执行 3 任务,task.queue 事件链广播,模型工具 audit 留痕', async () => {
  const dir = freshDir('pt-a7')
  const executed: string[] = []
  const app = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    taskQueue: {
      intervalMs: 3_600_000, // 推远自动轮询防竞争,本测手动 tick 驱动
      executor: async (task) => {
        executed.push(task.title)
        return { status: 'ok', output: '完成' }
      },
    },
  })
  try {
    const q = app.taskQueue!
    // 统一面板实时追踪:订阅 task.queue 总线(面板/SSE 的数据源)
    const events: string[] = []
    const unsubscribe = app.capability.dataBus.subscribe('task.queue', (m) => {
      events.push((m.payload as { kind: string }).kind)
    })
    // 并行多任务:3 个到期任务一次 tick 全部执行
    const past = new Date(Date.now() - 60_000).toISOString()
    q.create({ title: '多任务-1', instructions: 'a', schedule: { kind: 'once', at: past } })
    q.create({ title: '多任务-2', instructions: 'b', schedule: { kind: 'once', at: past } })
    q.create({ title: '多任务-3', instructions: 'c', schedule: { kind: 'once', at: past } })
    const runs = await q.tick(new Date())
    assert.equal(runs.length, 3, '一次 tick 并行执行 3 个到期任务')
    assert.equal(runs.filter((r) => r.status === 'ok').length, 3)
    assert.deepEqual(executed.filter((t) => t.startsWith('多任务')).sort(), ['多任务-1', '多任务-2', '多任务-3'])
    // 事件链实时广播:创建×3 + 每任务 running快照/run.started/run.finished/完成快照
    const count = (kind: string) => events.filter((k) => k === kind).length
    assert.equal(count('task.created'), 3)
    assert.equal(count('run.started'), 3)
    assert.equal(count('run.finished'), 3)
    assert.equal(count('task.updated'), 6, '每任务 2 条状态快照(running + 完成)')
    // 模型工具链路(faux 编排):task_create → task_list → task_run,audit.jsonl 交付留痕
    assert.ok(app.faux)
    app.faux.setResponses([
      fauxAssistantMessage([fauxToolCall('task_create', { title: '模型建任务', instructions: '模型创建的跟进任务' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('task_list', {})], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('task_run', { id: 't-4' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('任务已建、已列、已执行'),
    ])
    const sub = await app.root.submit({ type: 'input', content: '建一个任务,列出并执行' }, ctx)
    const settled = await sub.wait(ctx)
    assert.equal(settled.status, 'done')
    for (const t of ['task_create', 'task_list', 'task_run']) {
      const entries = execEntries(dir, t)
      assert.equal(entries.length, 1, `${t} 应有 1 条 execution 审计留痕`)
      assert.ok(!entries[0]?.isError, `${t} 不应为错误`)
    }
    // 模型建的任务经 task_run 手动执行成功(手动任务成功后保持 pending 可复跑)
    const modelTask = q.list().find((t) => t.title === '模型建任务')
    assert.ok(modelTask, '模型建的任务应入队')
    assert.equal(modelTask.runCount, 1)
    assert.equal(modelTask.lastStatus, 'ok')
    assert.equal(count('task.created'), 4, '模型工具建任务也广播 task.created')
    assert.equal(count('run.finished'), 4, '模型手动执行也广播 run.finished')
    unsubscribe()
  } finally {
    await app.close()
  }
})

// ===========================================================================
// B 组 = n8n inbox + OpenWorker 消息网关语义(5 项)
// OpenWorker 运行时实证:inbox.json 状态化收件箱(items[],state open→resolved,
// resolution 落决议,created_at/resolved_at 双时间戳);unrouted.json 未路由隔离留痕;
// persona_connections.json 渠道连接注册表。
// ===========================================================================

// 多渠道入站归一:统一信封(channel/direction/peer/seq/at)落同一事件流,渠道间隔离,
// 全局 seq 单调递增;出站 send 留痕 direction='out'(出站留痕语义)。
// 对照 OpenWorker inbox.json items[] 状态化收件箱 —— pi-kernel 以统一信封等价表达。
await test('B1 多渠道入站归一:三渠道统一信封落同一事件流,渠道隔离,seq 全局单调,出站留痕', async () => {
  const dir = freshDir('pt-b1')
  const gw = createMessageGateway({ stateDir: dir })
  // 三渠道入站归一(whatsapp/wecom/slack 三渠道 mock)
  const m1 = gw.simulateInbound('whatsapp', 'WhatsApp 咨询', '+8613800001111')
  const m2 = gw.simulateInbound('wecom', '企微咨询', 'wx_user_2')
  const m3 = gw.simulateInbound('slack', 'Slack 咨询', '@slackeer')
  // 全局 seq 单调递增(归一信封的全局序,重启回读自最大 seq 恢复)
  assert.equal(m1.seq, 1)
  assert.equal(m2.seq, 2)
  assert.equal(m3.seq, 3)
  // 渠道隔离:各渠道只看到自己的消息
  assert.equal(gw.history('whatsapp').length, 1)
  assert.equal(gw.history('wecom').length, 1)
  assert.equal(gw.history('slack').length, 1)
  assert.equal(gw.history('whatsapp')[0]!.text, 'WhatsApp 咨询')
  // 归一信封字段齐备(channel/direction/peer/id/at)
  const env = gw.history('slack')[0]!
  assert.equal(env.direction, 'in')
  assert.equal(env.peer, '@slackeer')
  assert.ok(env.id.length > 0 && env.at > 0)
  // 出站留痕:send 落 direction='out'(对照 OpenWorker 出站留痕)
  const out = gw.send('whatsapp', '已收到您的咨询', '+8613800001111')
  assert.equal(out.direction, 'out')
  assert.equal(gw.history('whatsapp').filter((m) => m.direction === 'out').length, 1)
  // messages.jsonl 统一事件流留痕:入站 3 条 received + 出站 1 条 sent
  const lines = readFileSync(join(dir, 'messages.jsonl'), 'utf8').split('\n').filter((l) => l.trim().length > 0)
  assert.equal(lines.length, 4)
  const kinds = lines.map((l) => (JSON.parse(l) as { kind: string }).kind)
  assert.deepEqual(kinds, ['message.received', 'message.received', 'message.received', 'message.sent'])
})

// 已读/未读水位线:对照 OpenWorker state open→resolved 语义(OpenWorker 用
// state 双值 + created_at/resolved_at 双时间戳;pi-kernel 用 seq>水位线表达未读,
// markRead 推进水位线 —— 等价语义)。水位线天然幂等,重启不漂移。
// 注:messageId 幂等去重在当前实现中无对应 API(见文件头「已知语义差异」);
// 此处对标等价幂等语义:回读重建不产生重复消息(每条消息重启后仍恰一条)。
await test('B2 已读/未读水位线:markRead 后未读归零,新消息重新计数,重启回读不重复不漂移', async () => {
  const dir = freshDir('pt-b2')
  const gw = createMessageGateway({ stateDir: dir })
  gw.simulateInbound('whatsapp', '第一条', 'p1')
  gw.simulateInbound('whatsapp', '第二条', 'p1')
  assert.equal(gw.unread('whatsapp'), 2, '两条入站全未读(对照 open)')
  // markRead:水位线推进到当前最大 seq,未读归零(对照 open→resolved)
  gw.markRead('whatsapp')
  assert.equal(gw.unread('whatsapp'), 0, 'markRead 后未读归零(对照 resolved)')
  // 水位线之后的新消息重新计数
  gw.simulateInbound('whatsapp', '新的一条', 'p1')
  assert.equal(gw.unread('whatsapp'), 1)
  // 重启回读:消息不重复(每条恰一条,幂等),水位线跨重启不漂移
  const gw2 = createMessageGateway({ stateDir: dir })
  assert.equal(gw2.history('whatsapp').length, 3, '回读重建不产生重复消息(每条恰一条)')
  assert.equal(gw2.unread('whatsapp'), 1, '已读水位线跨重启恢复,未读计数不漂移')
})

// 渠道目录:对照 OpenWorker persona_connections.json 渠道连接注册表 ——
// gateway.channels() 列出渠道连接(id/brandName/status),宿主注入覆盖目录,
// 注入的渠道即可正常收发(注册即可用)。
await test('B3 渠道目录:缺省三平台 mock 占位,宿主注入渠道连接覆盖目录,注册即可用', async () => {
  const dir = freshDir('pt-b3')
  // 缺省目录:三平台 mock 占位
  const gw = createMessageGateway({ stateDir: dir })
  const def = gw.channels()
  assert.deepEqual(def.map((c) => c.id).sort(), ['slack', 'wecom', 'whatsapp'])
  assert.ok(def.every((c) => c.status === 'mock'), '缺省渠道为 mock 占位(未接真实连接)')
  // 宿主注入渠道连接(对照 persona_connections 注册表:登记即可用)
  const dir2 = freshDir('pt-b3-injected')
  const gw2 = createMessageGateway({
    stateDir: dir2,
    channels: [
      { id: 'whatsapp', brandName: 'WhatsApp', status: 'configured', binding: { token: 'host-injected' } },
      { id: 'telegram', brandName: 'Telegram', status: 'configured' },
    ],
  })
  const cs = gw2.channels()
  assert.equal(cs.length, 2)
  assert.ok(cs.every((c) => c.status === 'configured'), '注入渠道为 configured(已连接)')
  assert.equal(cs[0]!.binding?.token, 'host-injected')
  // 注册即可用:注入渠道直接收发
  gw2.simulateInbound('telegram', '新渠道消息', '@tuser')
  assert.equal(gw2.history('telegram').length, 1)
  // channels() 返回副本:外部篡改不污染内部目录
  cs[0]!.id = 'hacked'
  assert.equal(gw2.channels()[0]!.id, 'whatsapp', '目录副本防篡改')
})

// 入站事件联动:入站消息经总线广播(实现 topic 为 channels.inbox,任务规格中
// channel.in.* 的实际落地名),宿主事件回调联动建任务并触发执行(n8n inbox
// 触发器语义:消息到达 → 触发工作流)。
await test('B4 入站事件联动:channel.in 事件广播(channels.inbox topic),消息到达联动触发任务执行', async () => {
  const dir = freshDir('pt-b4')
  const app = await createCliApp({ stateDir: dir, consolePort: 0 })
  try {
    const gw = app.messageGateway!
    const q = app.taskQueue!
    const received: Array<{ channel: string; text: string; peer: string }> = []
    const unsubscribe = app.capability.dataBus.subscribe('channels.inbox', (m) => {
      const evt = m.payload as { kind: string; message: { channel: string; text: string; peer: string } }
      if (evt.kind !== 'message.received') return
      received.push({ channel: evt.message.channel, text: evt.message.text, peer: evt.message.peer })
      // n8n inbox 触发器语义:消息到达 → 联动建任务(once 缺省立即到期)待执行
      q.create({ title: `处理消息:${evt.message.text}`, instructions: '处理入站消息', schedule: { kind: 'once' } })
    })
    // 入站 → 事件广播(channels.inbox topic)→ 联动建任务
    gw.simulateInbound('whatsapp', '紧急咨询', '+8613800001111')
    assert.equal(received.length, 1, '入站消息应同步广播 channel.in 事件(实现 topic channels.inbox)')
    assert.equal(received[0]!.text, '紧急咨询')
    assert.equal(received[0]!.peer, '+8613800001111')
    const task = q.list().find((t) => t.title.includes('紧急咨询'))
    assert.ok(task, '入站事件回调应联动创建任务')
    // 触发执行:消息联动的任务到期被执行
    const runs = await q.tick(new Date())
    assert.equal(runs.length, 1)
    assert.equal(runs[0]!.status, 'ok')
    assert.equal(q.get(task.id)!.status, 'done', '消息联动的任务已执行完成')
    unsubscribe()
  } finally {
    await app.close()
  }
})

// 已知语义差异(如实断言):OpenWorker 对未路由消息落 unrouted.json 隔离留痕(不丢弃);
// pi-kernel 对未知渠道直接抛错拒绝(不静默落死信队列)—— 测试断言抛错行为本身。
// 模型侧只读工具 channel_history 对未知渠道优雅降级返回提示文本,不抛错。
await test('B5 未知渠道差异:pi-kernel 抛错拒绝(对照 OpenWorker unrouted 隔离留痕),模型工具优雅降级', async () => {
  const dir = freshDir('pt-b5')
  const gw = createMessageGateway({ stateDir: dir })
  // 语义差异:OpenWorker 落 unrouted.json 隔离;pi-kernel 抛错拒绝(入站/出站/读历史一致)
  assert.throws(() => gw.simulateInbound('telegram', '未知渠道消息', 'p1'), /未知渠道/, '未知渠道入站应抛错(非 unrouted 隔离)')
  assert.throws(() => gw.send('sms', '外发', 'p1'), /未知渠道/, '未知渠道出站应抛错')
  assert.throws(() => gw.history('email'), /未知渠道/, '未知渠道读历史应抛错')
  // 抛错零留痕:不落任何事件流(与 OpenWorker unrouted.json 留痕路径相反)
  assert.ok(!existsSync(join(dir, 'messages.jsonl')), '拒绝路径不产生任何消息留痕')
  // 模型侧只读工具优雅降级:未知渠道返回提示文本,不抛错不报错
  const dir2 = freshDir('pt-b5-model')
  const app = await createCliApp({ stateDir: dir2, consolePort: 0 })
  try {
    assert.ok(app.faux)
    app.faux.setResponses([
      fauxAssistantMessage([fauxToolCall('channel_history', { channel: 'telegram' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('该渠道不在目录内'),
    ])
    const sub = await app.root.submit({ type: 'input', content: '看看 telegram 渠道的消息' }, ctx)
    const settled = await sub.wait(ctx)
    assert.equal(settled.status, 'done')
    const entries = execEntries(dir2, 'channel_history')
    assert.equal(entries.length, 1)
    assert.ok(!entries[0]?.isError, '只读工具对未知渠道应优雅降级,不报错')
  } finally {
    await app.close()
  }
})

// ===========================================================================
// C 组 = DataWeave 数据下达语义(4 项)
// ===========================================================================

// v1 manifest 全量入库:manifest 拉取 → hash 增量 → sha256 校验 → 内容寻址入库
// raws + meta 元数据层平文件 + index 版本记录 + 日级快照留痕。
await test('C1 v1 全量入库:三文件入 raws 内容寻址,meta 落平文件,index 记版本,快照留痕', async () => {
  const dir = freshDir('pt-c1')
  const ff = fakeFetch()
  seedV1(ff)
  const dd = createDataDelivery({ stateDir: dir, sources: [CATALOG_SOURCE], fetchImpl: ff.impl })
  assert.deepEqual(dd.sources().map((s) => s.pack), ['catalog'], '注入数据源应生效')
  const r = await dd.sync('catalog')
  assert.deepEqual([...r.changed].sort(), ['README.md', 'prices.json', 'products.json'], '首轮三文件全量入库')
  assert.equal(r.unchanged, 0)
  assert.equal(r.failed.length, 0)
  assert.equal(r.version, 'v1')
  // raws 内容寻址:<hash前2>/<hash>,内容原样
  const ph = h(PRODUCTS_V1)
  assert.equal(readFileSync(join(dir, 'datastore', 'raws', ph.slice(0, 2), ph), 'utf8'), PRODUCTS_V1)
  // meta 元数据层平文件:meta/<pack>/<path>(agent 可直读)
  assert.equal(readFileSync(join(dir, 'datastore', 'meta', 'catalog', 'README.md'), 'utf8'), META_README)
  // index 记录包版本
  const index = JSON.parse(readFileSync(join(dir, 'datastore', 'index.json'), 'utf8')) as {
    packs: Record<string, { version?: string }>
  }
  assert.equal(index.packs.catalog?.version, 'v1')
})

// v2 增量:远端推进 v2 → check 只发现变更文件 → sync 只下载变更文件,
// 未变更文件零重复下载(fakeFetch counts 断言),manifest 每轮必拉(远端权威清单)。
await test('C2 v2 增量:check 只报变更文件,sync 只下载变更,未变更文件零重复下载', async () => {
  const dir = freshDir('pt-c2')
  const ff = fakeFetch()
  seedV1(ff)
  const dd = createDataDelivery({ stateDir: dir, sources: [CATALOG_SOURCE], fetchImpl: ff.impl })
  await dd.sync('catalog')
  // 远端推进 v2:仅 products.json 变更
  ff.routes.set(MANIFEST_URL, manifestV2())
  ff.routes.set(`${BASE}/products.json`, PRODUCTS_V2)
  const c = await dd.check('catalog')
  assert.equal(c.upToDate, false)
  assert.equal(c.localVersion, 'v1')
  assert.equal(c.remoteVersion, 'v2')
  assert.deepEqual(c.changes, ['products.json'], 'check 只发现变更文件')
  const r = await dd.sync('catalog')
  assert.deepEqual(r.changed, ['products.json'], '增量只下载变更文件')
  assert.equal(r.unchanged, 2)
  assert.equal(r.version, 'v2')
  // 零重复下载:未变更文件仍只下载 1 次,变更文件 2 次(v1+v2)
  assert.equal(ff.counts.get(`${BASE}/prices.json`), 1, '未变更文件零重复下载')
  assert.equal(ff.counts.get(`${BASE}/README.md`), 1, 'meta 未变更零重复下载')
  assert.equal(ff.counts.get(`${BASE}/products.json`), 2, '变更文件下载 2 次(v1+v2)')
  // manifest 每轮必拉(v1 sync + v2 check + v2 sync ≥ 3 次)
  assert.ok((ff.counts.get(MANIFEST_URL) ?? 0) >= 3, 'manifest 每轮必拉(远端权威清单)')
  // 新内容入库,旧内容寻址留存(版本回退审计依据)
  const ph2 = h(PRODUCTS_V2)
  assert.equal(readFileSync(join(dir, 'datastore', 'raws', ph2.slice(0, 2), ph2), 'utf8'), PRODUCTS_V2)
})

// meta 元数据层 agent 可直读:平文件 meta/<pack>/<path> 直接可读;模型侧经
// data_meta_list/data_meta_read 只读工具读取(先读元数据再探数据,防逐表探索)。
await test('C3 meta 元数据层:平文件 agent 可直读,模型工具 data_meta_list/data_meta_read 放行', async () => {
  const dir = freshDir('pt-c3')
  const ff = fakeFetch()
  seedV1(ff)
  const app = await createCliApp({
    stateDir: dir,
    consolePort: 0,
    dataDelivery: { sources: [CATALOG_SOURCE], fetchImpl: ff.impl },
  })
  try {
    // 宿主先同步(observe 模式拦模型写,数据下达由宿主发起)
    await app.dataDelivery!.sync('catalog')
    // 平文件直读:meta/<pack>/<path>(agent 可直读)
    assert.equal(readFileSync(join(dir, 'datastore', 'meta', 'catalog', 'README.md'), 'utf8'), META_README)
    // 模型侧只读工具链路(faux 编排):meta_list → meta_read
    assert.ok(app.faux)
    app.faux.setResponses([
      fauxAssistantMessage([fauxToolCall('data_meta_list', { pack: 'catalog' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('data_meta_read', { pack: 'catalog', path: 'README.md' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('元数据已列出并读取'),
    ])
    const sub = await app.root.submit({ type: 'input', content: '列出并读取 catalog 元数据' }, ctx)
    const settled = await sub.wait(ctx)
    assert.equal(settled.status, 'done')
    for (const t of ['data_meta_list', 'data_meta_read']) {
      const entries = execEntries(dir, t)
      assert.equal(entries.length, 1, `${t} 应有 1 条 execution 留痕`)
      assert.ok(!entries[0]?.isError, `${t} 不应为错误`)
    }
  } finally {
    await app.close()
  }
})

// 重启恢复:新建实例回读 index 后增量判定命中,零重复下载;manifest 每轮必拉
// (重启不缓存远端清单,以远端为权威)。
await test('C4 重启恢复:新建实例回读 index 后增量跳过,零重复下载,manifest 每轮必拉', async () => {
  const dir = freshDir('pt-c4')
  const ff = fakeFetch()
  seedV1(ff)
  const a = createDataDelivery({ stateDir: dir, sources: [CATALOG_SOURCE], fetchImpl: ff.impl })
  await a.sync('catalog')
  assert.equal(ff.counts.get(`${BASE}/products.json`), 1)
  // 重启:新建实例同 stateDir(datastore 构造时回读 index)
  const b = createDataDelivery({ stateDir: dir, sources: [CATALOG_SOURCE], fetchImpl: ff.impl })
  const r = await b.sync('catalog')
  assert.deepEqual(r.changed, [], '重启后增量判定全部命中')
  assert.equal(r.unchanged, 3)
  assert.equal(ff.counts.get(`${BASE}/products.json`), 1, '重启不触发重复下载')
  assert.equal(ff.counts.get(`${BASE}/README.md`), 1, 'meta 重启零重复下载')
  // manifest 每轮必拉(重启后仍拉 manifest 判定增量,不信任本地缓存)
  assert.ok((ff.counts.get(MANIFEST_URL) ?? 0) >= 2, 'manifest 每轮必拉')
})

// ---------------------------------------------------------------------------

console.log(`\n${failed === 0 ? '全部通过' : '存在失败'}:${passed} passed, ${failed} failed`)
if (failed > 0) process.exitCode = 1
// 跑完清理场景临时目录(失败时保留现场便于排查)
if (failed === 0) rmSync(TMP_ROOT, { recursive: true, force: true })
