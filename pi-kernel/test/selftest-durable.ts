// test/selftest-durable.ts — durable 底座自测(PLAN-v3 M4)。
// 覆盖:落盘/重开续跑/requestId 幂等/嵌套 executeTool/审批三档/自治三档/日预算拒绝/草稿闸门 M1+M2。
// 不依赖 LLM:faux provider 编排回复(fauxAssistantMessage / fauxToolCall)。
// 运行:npx jiti test/selftest-durable.ts

import { strict as assert } from 'node:assert'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { Type } from '@earendil-works/pi-ai'
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux'
import { defineExtension, defineTool } from '@earendil-works/pi-durable'
import { createDurableApp } from '../durable/app.ts'
import { createAutonomyExtension } from '../durable/autonomy.ts'
import { createDraftGate, createOutboxDeliverer, type DraftItem, type DraftSeed } from '../durable/draft-gate.ts'
import { createTaskQueue, type TaskExecutor, type TaskRunResult } from '../durable/task-queue.ts'
import { createTaskQueueNative, TaskQueueStoreDoc } from '../durable/task-queue-native.ts'
import { createMessageGateway } from '../durable/message-gateway.ts'
import type { MessageGatewayEvent } from '../durable/message-gateway.ts'
import { createEscalation } from '../durable/escalation.ts'
import type { EscalationEvent } from '../durable/escalation.ts'
import { createProgressList } from '../durable/progress-list.ts'
import type { ProgressEvent } from '../durable/progress-list.ts'
import { createRequestBroker } from '../durable/request-broker.ts'
import type { RequestBrokerEvent } from '../durable/request-broker.ts'
import { createSessionRoots } from '../durable/session-roots.ts'
import type { SessionRootEvent } from '../durable/session-roots.ts'
import { createCollabBoard } from '../durable/collab-board.ts'
import type { CollabEvent } from '../durable/collab-board.ts'
import {
  applyToOutbound,
  capUserMessages,
  createCompaction,
  estimateTokens,
  extractUserMessages,
  extractWorkingState,
  isContextOverflow,
  pickBoundary,
  shouldCompact,
  triggerTokens,
} from '../durable/compaction.ts'
import type { CompactionEvent, CompactionMessage } from '../durable/compaction.ts'
import { createCliApp } from '../cli/cli-app.ts'
import { ApprovalGate, createApprovalAudit } from '../extensions/approval-audit.ts'
import { createCapabilityRuntime } from '../extensions/capability-runtime.ts'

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
const TMP_ROOT = join(tmpdir(), 'selftest-durable-tmp')

function freshDir(name: string): string {
  const dir = join(TMP_ROOT, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

function todayStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function readAuditJsonl(stateDir: string): Array<Record<string, unknown>> {
  const file = join(stateDir, 'audit.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').filter((l) => l.trim().length > 0).map((l) => JSON.parse(l) as Record<string, unknown>)
}

function execEntries(stateDir: string, tool: string): Array<Record<string, unknown>> {
  return readAuditJsonl(stateDir).filter((e) => e.event === 'execution' && e.tool === tool)
}

async function entryKinds(app: Awaited<ReturnType<typeof createDurableApp>>): Promise<string[]> {
  const conv = await app.harness.conversation(app.root.id, ctx)
  assert.ok(conv, 'root 会话应可寻址')
  const page = await conv.entries({ order: 'ascending' }, 100, undefined, ctx)
  return page.items.map((e) => e.kind)
}

// ---------------------------------------------------------------------------
// 1. faux 回复 + input 落盘(pi.user / pi.assistant 进转录)
// ---------------------------------------------------------------------------
const basicDir = freshDir('basic')
const basicApp = await createDurableApp({ stateDir: basicDir })
await test('落盘:input 落 pi.user,faux 回复落 pi.assistant', async () => {
  assert.ok(basicApp.faux, '无 BYO 模型时应暴露 faux 控制柄')
  basicApp.faux.setResponses([fauxAssistantMessage('你好,durable')])
  const sub = await basicApp.root.submit({ type: 'input', content: 'ping' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  const kinds = await entryKinds(basicApp)
  assert.ok(kinds.includes('pi.user'), `应含 pi.user,实际:${kinds.join(',')}`)
  assert.ok(kinds.includes('pi.assistant'), `应含 pi.assistant,实际:${kinds.join(',')}`)
})
await basicApp.close()

// ---------------------------------------------------------------------------
// 2. 重开续跑:同 stateDir 二次打开,会话与转录完整恢复
// ---------------------------------------------------------------------------
await test('重开续跑:close 后重开同 stateDir,会话/条目仍在', async () => {
  const app2 = await createDurableApp({ stateDir: basicDir })
  const page = await app2.storage.scanConversations({}, 10, undefined, ctx)
  assert.ok(page.items.length >= 1, '扫描应找到已落盘会话')
  const conv = await app2.harness.conversation(app2.root.id, ctx)
  assert.ok(conv, 'root 会话应恢复')
  const entries = await conv.entries({}, 100, undefined, ctx)
  const kinds = entries.items.map((e) => e.kind)
  assert.ok(kinds.includes('pi.user') && kinds.includes('pi.assistant'), `重开后转录应完整,实际:${kinds.join(',')}`)
  await app2.close()
})

// ---------------------------------------------------------------------------
// 3. requestId 幂等:同 requestId 重复提交返回原 submission,不写新条目
// ---------------------------------------------------------------------------
await test('requestId 幂等:重复提交返回同 id,转录不重复', async () => {
  const dir = freshDir('idempotent')
  const app = await createDurableApp({ stateDir: dir })
  assert.ok(app.faux)
  app.faux.setResponses([fauxAssistantMessage('第一轮回复')])
  const sub1 = await app.root.submit({ type: 'input', content: 'first', requestId: 'req-1' }, ctx)
  const settled1 = await sub1.wait(ctx)
  assert.equal(settled1.status, 'done')
  const sub2 = await app.root.submit({ type: 'input', content: 'second-should-be-ignored', requestId: 'req-1' }, ctx)
  assert.equal(sub2.id, sub1.id, '同 requestId 应返回原 submission id')
  const settled2 = await sub2.wait(ctx)
  assert.equal(settled2.status, 'done')
  const kinds = await entryKinds(app)
  const userCount = kinds.filter((k) => k === 'pi.user').length
  assert.equal(userCount, 1, `pi.user 应只有 1 条(第二次提交不落盘),实际:${userCount}`)
  await app.close()
})

// ---------------------------------------------------------------------------
// 4. 嵌套 executeTool:outer 内调 inner,两者均留审计 execution 条目
// ---------------------------------------------------------------------------
await test('嵌套 executeTool:outer 调 inner,审计两条 execution', async () => {
  const dir = freshDir('nested')
  const inner = defineTool({
    name: 'inner',
    description: '嵌套内层工具',
    parameters: Type.Object({ v: Type.String() }),
    async execute(args) {
      return { output: [{ type: 'text', text: `inner:${args.v}` }] }
    },
  })
  const outer = defineTool({
    name: 'outer',
    description: '嵌套外层工具(executeTool 调 inner)',
    parameters: Type.Object({ v: Type.String() }),
    async execute(args, api, context) {
      const nested = await api.executeTool('inner', { v: args.v }, context)
      const ok = nested.isError !== true
      return { output: [{ type: 'text', text: `outer(${args.v}) nested_ok=${String(ok)}` }] }
    },
  })
  const audit = createApprovalAudit({ stateDir: dir })
  const demoExt = defineExtension({ name: 'nested-demo', tools: [outer, inner] })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension, demoExt] })
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('outer', { v: 'x' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('嵌套完成'),
  ])
  const sub = await app.root.submit({ type: 'input', content: 'run nested' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  const outerExecs = execEntries(dir, 'outer')
  const innerExecs = execEntries(dir, 'inner')
  assert.equal(outerExecs.length, 1, `outer 应有 1 条 execution,实际:${outerExecs.length}`)
  assert.equal(innerExecs.length, 1, `inner 应有 1 条 execution(嵌套调用留痕),实际:${innerExecs.length}`)
  assert.equal(outerExecs[0]?.isError, false, 'outer 不应为错误')
  assert.ok(String(outerExecs[0]?.outputSummary ?? '').includes('nested_ok=true'), 'outer 输出应确认嵌套成功')
  await app.close()
})

// ---------------------------------------------------------------------------
// 5. 审批闸门三态(纯逻辑:UI 确认 / headless deny / headless allow / 非审批早退)
// ---------------------------------------------------------------------------
await test('审批闸门:UI true 通过 / UI false 拒绝 / headless deny 默认拒绝 / headless allow 放行 / 非审批 policy 早退', async () => {
  const decisions: Array<Record<string, unknown>> = []
  const gate = new ApprovalGate((entry) => decisions.push(entry as unknown as Record<string, unknown>), 'deny')
  // headless deny(无 UI 默认拒绝)
  gate.require('t1')
  const d1 = await gate.check({ tool: 't1', input: {} })
  assert.equal(d1.approved, false)
  assert.equal(d1.via, 'auto')
  // UI 确认 true
  gate.setUI({ confirm: async () => true })
  gate.require('t2')
  const d2 = await gate.check({ tool: 't2', input: {} })
  assert.equal(d2.approved, true)
  assert.equal(d2.via, 'user')
  // UI 确认 false
  gate.setUI({ confirm: async () => false })
  const d3 = await gate.check({ tool: 't2', input: {} })
  assert.equal(d3.approved, false)
  assert.equal(d3.via, 'user')
  // 非审批工具:policy 早退,不产生决策条目
  const before = decisions.length
  const d4 = await gate.check({ tool: 'not-registered', input: {} })
  assert.equal(d4.approved, true)
  assert.equal(d4.via, 'policy')
  assert.equal(decisions.length, before, 'policy 早退不应写审计')
  // 调用方判定 required(autonomy 路径):无 UI + headless deny → 拒绝
  gate.setUI(null)
  const d5 = await gate.check({ tool: 'caller-required', input: {}, required: true })
  assert.equal(d5.approved, false)
  assert.equal(d5.via, 'auto')
})

// ---------------------------------------------------------------------------
// 6. 审计落盘:createApprovalAudit 决策条目落 audit.jsonl
// ---------------------------------------------------------------------------
await test('审计落盘:决策条目经闸门自动写入 audit.jsonl', async () => {
  const dir = freshDir('audit-file')
  const audit = createApprovalAudit({ stateDir: dir, headless: 'deny' })
  audit.gate.require('needApproval', { reason: '写操作' })
  const decision = await audit.gate.check({ tool: 'needApproval', input: { a: 1 } })
  assert.equal(decision.approved, false)
  const entries = readAuditJsonl(dir)
  const decisionEntries = entries.filter((e) => e.tool === 'needApproval' && e.event !== 'execution')
  assert.equal(decisionEntries.length, 1, `应有 1 条决策条目,实际:${decisionEntries.length}`)
  assert.equal(decisionEntries[0]?.approved, false)
  assert.equal(decisionEntries[0]?.via, 'auto')
})

// ---------------------------------------------------------------------------
// 7. 自治三档:observe 拦截 / draft 无闸门拒绝 / draft 过闸放行 / act 免审放行
// ---------------------------------------------------------------------------
async function runAutonomy(name: string, mode: 'observe' | 'draft' | 'act'): Promise<string> {
  const dir = freshDir(`autonomy-${name}`)
  const audit = createApprovalAudit({ stateDir: dir, headless: 'allow' })
  const autonomy = createAutonomyExtension({ mode, writeTools: ['writer'] })
  const writer = defineTool({
    name: 'writer',
    description: '写工具(测试用)',
    parameters: Type.Object({}),
    async execute() {
      return { output: [{ type: 'text', text: 'written' }] }
    },
  })
  const writerExt = defineExtension({ name: 'writer-ext', tools: [writer] })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension, autonomy, writerExt] })
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('writer', {})], { stopReason: 'toolUse' }),
    fauxAssistantMessage('已处理'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '写点什么' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done', `${name}: submission 应正常结束`)
  await app.close()
  return dir
}

await test('自治 observe:写工具被拦截,无 execution 审计', async () => {
  const dir = await runAutonomy('observe', 'observe')
  assert.equal(execEntries(dir, 'writer').length, 0, 'observe 模式 writer 不应执行')
})
await test('自治 draft 无闸门:默认拒绝,无 execution 审计', async () => {
  const dir = await runAutonomy('draft-nogate', 'draft')
  assert.equal(execEntries(dir, 'writer').length, 0, 'draft 无闸门 writer 不应执行')
})
await test('自治 draft 过闸(headless allow):放行执行', async () => {
  // draft + 闸门:autonomy 直接复用同一 stateDir 的 approval-audit 闸门
  const dir = freshDir('autonomy-draft-gate')
  const audit = createApprovalAudit({ stateDir: dir, headless: 'allow' })
  const autonomy = createAutonomyExtension({ mode: 'draft', writeTools: ['writer'], approval: audit.gate })
  const writer = defineTool({
    name: 'writer',
    description: '写工具(测试用)',
    parameters: Type.Object({}),
    async execute() {
      return { output: [{ type: 'text', text: 'written' }] }
    },
  })
  const writerExt = defineExtension({ name: 'writer-ext', tools: [writer] })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension, autonomy, writerExt] })
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('writer', {})], { stopReason: 'toolUse' }),
    fauxAssistantMessage('已写'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '写' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  await app.close()
  assert.equal(execEntries(dir, 'writer').length, 1, 'draft 过闸后 writer 应执行 1 次')
})
await test('自治 act:免审放行执行', async () => {
  const dir = await runAutonomy('act', 'act')
  assert.equal(execEntries(dir, 'writer').length, 1, 'act 模式 writer 应执行 1 次')
})

// ---------------------------------------------------------------------------
// 8. 日预算:账本回读恢复 + 超限后数据工具拒绝执行
// ---------------------------------------------------------------------------
await test('日预算:无预算不过限;预写账本重开回读后超限', async () => {
  const dir = freshDir('budget')
  const cap0 = createCapabilityRuntime({ stateDir: dir, budgetTokensPerDay: 0 })
  assert.equal(cap0.metrics.overBudget(), false, 'limit=0 表示不设预算')
  assert.equal(cap0.metrics.snapshot().budget.limit, 0)
  // 预写今日账本(模拟昨日进程已记账后重启)
  const tokensDir = join(dir, 'capability-tokens')
  mkdirSync(tokensDir, { recursive: true })
  writeFileSync(
    join(tokensDir, `${todayStr()}.jsonl`),
    `${JSON.stringify({ time: new Date().toISOString(), model: 'faux/faux-1', inputTokens: 300, outputTokens: 200, tokens: 500 })}\n`,
    'utf8',
  )
  const cap1 = createCapabilityRuntime({ stateDir: dir, budgetTokensPerDay: 100 })
  assert.equal(cap1.metrics.overBudget(), true, '回读 500 tokens 应超 100 上限')
  assert.equal(cap1.metrics.snapshot().budget.used, 500)
  assert.equal(cap1.metrics.snapshot().budget.limit, 100)
})

await test('日预算拒绝:超限后 data_pull 抛错,数据不落总线', async () => {
  const dir = freshDir('budget-reject')
  // 预写超限账本
  const tokensDir = join(dir, 'capability-tokens')
  mkdirSync(tokensDir, { recursive: true })
  writeFileSync(
    join(tokensDir, `${todayStr()}.jsonl`),
    `${JSON.stringify({ time: new Date().toISOString(), model: 'faux/faux-1', inputTokens: 0, outputTokens: 0, tokens: 999 })}\n`,
    'utf8',
  )
  const cap = createCapabilityRuntime({ stateDir: dir, budgetTokensPerDay: 100 })
  const audit = createApprovalAudit({ stateDir: dir })
  assert.equal(cap.metrics.overBudget(), true)
  // data_pull 的本地数据源
  const dataFile = join(dir, 'sample.json')
  writeFileSync(dataFile, JSON.stringify([{ id: 1 }, { id: 2 }]), 'utf8')
  const app = await createDurableApp({ stateDir: dir, extensions: [cap.extension, audit.extension] })
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('data_pull', { source: dataFile.replaceAll('\\', '/') })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('收到'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '拉数据' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  await app.close()
  const pulls = execEntries(dir, 'data_pull')
  assert.equal(pulls.length, 1, `data_pull 应执行 1 次(被预算拒绝),实际:${pulls.length}`)
  assert.equal(pulls[0]?.isError, true, '超限执行应为错误结果(消除"根本没执行"假阳性)')
  assert.equal(existsSync(join(dir, 'databus.jsonl')), false, '预算超限时 data_pull 应在 ingest 前抛错,数据总线无消息')
})

// ---------------------------------------------------------------------------
// 9. 任务队列:手动任务 runNow / 手动任务成功后可反复触发 / tasks.jsonl 事件落盘
// ---------------------------------------------------------------------------
await test('任务队列:手动任务 runNow ok,成功后保持 pending 可反复触发,事件落盘', async () => {
  const dir = freshDir('taskq-manual')
  const results: TaskRunResult[] = [{ status: 'ok', output: '跑完了' }]
  const exec: TaskExecutor = async () => results.shift() ?? { status: 'ok' }
  const queue = createTaskQueue({ stateDir: dir, executor: exec })
  const task = queue.create({ title: '手动任务', instructions: '做点事' })
  assert.equal(task.schedule, null, '无 schedule = 手动任务')
  assert.equal(task.nextRunAt, null, '手动任务不自动调度')
  const run = await queue.runNow(task.id)
  assert.equal(run.trigger, 'manual')
  assert.equal(run.status, 'ok')
  const after = queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'pending', '手动任务成功后应保持 pending(可反复触发)')
  assert.equal(after.runCount, 1)
  assert.equal(after.lastStatus, 'ok')
  // 事件落盘:created + updated + run.started + run.finished
  const events = readFileSync(join(dir, 'tasks.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Record<string, unknown>)
  const kinds = events.map((e) => e.kind).join(',')
  assert.ok(kinds.includes('task.created'), `应含 task.created,实际:${kinds}`)
  assert.ok(kinds.includes('run.started') && kinds.includes('run.finished'), `应含 run.started/run.finished,实际:${kinds}`)
  // 再次手动触发
  const run2 = await queue.runNow(task.id)
  assert.equal(run2.status, 'ok')
  assert.equal(queue.get(task.id)?.runCount, 2, '手动任务可反复触发')
})

// ---------------------------------------------------------------------------
// 10. 任务队列:once 任务到期触发 + catchup(nextRunAt 早于进程启动 = 重启补跑)
// ---------------------------------------------------------------------------
await test('任务队列:once 任务 at 已过期 → tick 以 catchup 补跑,成功即 done', async () => {
  const dir = freshDir('taskq-once')
  const exec: TaskExecutor = async () => ({ status: 'ok', output: '补跑完成' })
  const queue = createTaskQueue({ stateDir: dir, executor: exec })
  const past = new Date(Date.now() - 60_000).toISOString()
  const task = queue.create({ title: '过期单次', instructions: '补我', schedule: { kind: 'once', at: past } })
  const started = await queue.tick(new Date())
  assert.equal(started.length, 1, '应触发 1 次运行')
  assert.equal(started[0]?.trigger, 'catchup', 'nextRunAt 早于进程启动应判 catchup')
  assert.equal(started[0]?.status, 'ok')
  const after = queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'done', 'once 任务成功即完成')
  // done 后不再触发
  const again = await queue.tick(new Date(Date.now() + 120_000))
  assert.equal(again.length, 0, 'done 任务不再调度')
})

await test('任务队列:once 任务 at 在未来 → 正常 schedule 触发(非 catchup)', async () => {
  const dir = freshDir('taskq-once-future')
  const exec: TaskExecutor = async () => ({ status: 'ok' })
  const queue = createTaskQueue({ stateDir: dir, executor: exec })
  const future = new Date(Date.now() + 30_000).toISOString()
  queue.create({ title: '未来单次', instructions: '等我', schedule: { kind: 'once', at: future } })
  // now 早于 at:不触发
  const early = await queue.tick(new Date())
  assert.equal(early.length, 0, '未到期不应触发')
  // now 晚于 at(但 nextRunAt 晚于进程启动):schedule
  const started = await queue.tick(new Date(Date.now() + 60_000))
  assert.equal(started.length, 1)
  assert.equal(started[0]?.trigger, 'schedule', '进程内正常到期应判 schedule')
})

// ---------------------------------------------------------------------------
// 11. 任务队列:cron 调度(nextRun 对齐下一匹配 + 成功后重排)
// ---------------------------------------------------------------------------
await test('任务队列:cron 任务 nextRunAt 为下一匹配点,成功后重排', async () => {
  const dir = freshDir('taskq-cron')
  const exec: TaskExecutor = async () => ({ status: 'ok' })
  const queue = createTaskQueue({ stateDir: dir, executor: exec })
  const task = queue.create({ title: '周期任务', instructions: '每 5 分钟', schedule: { kind: 'cron', cron: '*/5 * * * *' } })
  const now = new Date()
  const expected = new Date(now.getTime())
  expected.setSeconds(0, 0)
  do {
    expected.setMinutes(expected.getMinutes() + 1)
  } while (expected.getMinutes() % 5 !== 0)
  assert.equal(task.nextRunAt, expected.toISOString(), 'nextRunAt 应为下一个 5 分钟倍数')
  // 推进到到期后 tick
  const started = await queue.tick(new Date(expected.getTime() + 1000))
  assert.equal(started.length, 1)
  const after = queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'pending', 'cron 任务成功后回 pending')
  assert.equal(after.runCount, 1)
  // 重排到再下一个 5 分钟倍数
  const expected2 = new Date(expected.getTime())
  expected2.setMinutes(expected2.getMinutes() + 5)
  assert.equal(after.nextRunAt, expected2.toISOString(), '成功后应重排到下一个匹配点')
})

await test('任务队列:cron 无效表达式 → 创建即隔离(配置无效)', async () => {
  const dir = freshDir('taskq-cron-bad')
  const queue = createTaskQueue({ stateDir: dir })
  const task = queue.create({ title: '坏 cron', instructions: 'x', schedule: { kind: 'cron', cron: '99 * * * *' } })
  assert.equal(task.status, 'quarantined', '分钟字段 99 越界应创建即隔离')
  assert.equal(task.nextRunAt, null)
})

// ---------------------------------------------------------------------------
// 12. 任务队列:失败重试(attempts 单轮递增)→ 耗尽 failed → 手动重试成功
// ---------------------------------------------------------------------------
await test('任务队列:失败重试链 error → pending(retryAt) → 耗尽 failed;手动重试成功恢复', async () => {
  const dir = freshDir('taskq-retry')
  let calls = 0
  const exec: TaskExecutor = async () => {
    calls++
    if (calls <= 2) return { status: 'error', error: `第${calls}次失败` }
    return { status: 'ok', output: '第三次成功' }
  }
  const queue = createTaskQueue({ stateDir: dir, executor: exec, retryDelayMs: 0 })
  const past = new Date(Date.now() - 60_000).toISOString()
  const task = queue.create({
    title: '重试任务',
    instructions: '会失败两次',
    schedule: { kind: 'once', at: past },
    maxAttempts: 2,
  })
  // retryDelayMs=0:单次 tick 内完成整条重试链(catchup → error → retry → error → 耗尽)
  const started = await queue.tick(new Date())
  assert.equal(started.length, 2, `应共运行 2 次,实际 ${started.length}`)
  assert.ok(started.every((r) => r.trigger === 'catchup' || r.trigger === 'schedule'))
  const after = queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'failed', 'attempts 耗尽应为 failed')
  assert.equal(after.attempts, 2)
  assert.equal(after.failStreak, 1)
  assert.equal(after.lastStatus, 'error')
  assert.ok(after.lastError?.includes('第2次失败'), '应保留最后错误')
  // failed 后不再自动调度
  const again = await queue.tick(new Date(Date.now() + 120_000))
  assert.equal(again.length, 0, 'failed 的 once 任务不再自动调度')
  // 手动重试:attempts/failStreak 清零,成功
  const run = await queue.runNow(task.id)
  assert.equal(run.status, 'ok')
  const final = queue.get(task.id)
  assert.ok(final)
  assert.equal(final.status, 'done')
  assert.equal(final.attempts, 0, '手动重试应清零 attempts')
  assert.equal(final.failStreak, 0)
})

// ---------------------------------------------------------------------------
// 13. 任务队列:denied 直接隔离不重试;连续失败轮数达阈值隔离
// ---------------------------------------------------------------------------
await test('任务队列:denied → 直接 quarantined 不重试', async () => {
  const dir = freshDir('taskq-denied')
  let calls = 0
  const exec: TaskExecutor = async () => {
    calls++
    return { status: 'denied', error: '审批拒绝' }
  }
  const queue = createTaskQueue({ stateDir: dir, executor: exec, retryDelayMs: 0 })
  const task = queue.create({ title: '被拒任务', instructions: 'x' })
  const run = await queue.runNow(task.id)
  assert.equal(run.status, 'denied')
  assert.equal(calls, 1, 'denied 不应重试')
  const after = queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'quarantined', 'denied 应直接隔离')
  assert.ok(after.lastError?.includes('审批拒绝'))
})

await test('任务队列:连续失败轮数达 quarantineAfterRounds → 隔离', async () => {
  const dir = freshDir('taskq-streak')
  const exec: TaskExecutor = async () => ({ status: 'error', error: '总失败' })
  const queue = createTaskQueue({ stateDir: dir, executor: exec, retryDelayMs: 0 })
  const task = queue.create({
    title: '连败任务',
    instructions: 'x',
    schedule: { kind: 'cron', cron: '*/5 * * * *' },
    maxAttempts: 1,          // 每轮 1 次尝试即耗尽
    quarantineAfterRounds: 2, // 连续 2 轮全败 → 隔离
  })
  // 第一轮:耗尽 → failed + failStreak=1 < 2 → cron 重排
  const now = new Date()
  const due1 = new Date((task.nextRunAt ? Date.parse(task.nextRunAt) : now.getTime()) + 1000)
  const r1 = await queue.tick(due1)
  assert.equal(r1.length, 1)
  let after = queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'pending', 'failStreak=1 未达阈值,重排续跑')
  assert.equal(after.failStreak, 1)
  // 第二轮:耗尽 → failStreak=2 >= 2 → 隔离
  const due2 = new Date((after.nextRunAt ? Date.parse(after.nextRunAt) : due1.getTime()) + 1000)
  const r2 = await queue.tick(due2)
  assert.equal(r2.length, 1)
  after = queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'quarantined', '连续 2 轮全败应隔离')
  assert.equal(after.nextRunAt, null, '隔离后不再调度')
})

// ---------------------------------------------------------------------------
// 14. 任务队列:崩溃恢复(running 无 finished → pending,attempts 不计)
// ---------------------------------------------------------------------------
await test('任务队列:崩溃恢复:回读 running 无 finished → pending 且不计失败', async () => {
  const dir = freshDir('taskq-crash')
  mkdirSync(dir, { recursive: true })
  // 手工构造:任务 running + run.started 无 finished(模拟进程中断)
  const time = new Date().toISOString()
  const task = {
    id: 't-1',
    title: '中断任务',
    instructions: 'x',
    schedule: { kind: 'once', at: time },
    status: 'running',
    attempts: 0,
    failStreak: 0,
    runCount: 1,
    lastStatus: null,
    nextRunAt: time,
    retryAt: null,
    createdAt: time,
    updatedAt: time,
    maxAttempts: 3,
    maxRuns: 0,
    quarantineAfterRounds: 3,
  }
  const run = { runId: 'r-1', taskId: 't-1', trigger: 'schedule', startedAt: time, finishedAt: null, status: null }
  writeFileSync(
    join(dir, 'tasks.jsonl'),
    `${JSON.stringify({ time, kind: 'task.created', task })}\n${JSON.stringify({ time, kind: 'run.started', run })}\n`,
    'utf8',
  )
  const queue = createTaskQueue({ stateDir: dir, executor: async () => ({ status: 'ok' }) })
  assert.equal(queue.recoveredCount, 1, '应恢复 1 个中断任务')
  const after = queue.get('t-1')
  assert.ok(after)
  assert.equal(after.status, 'pending', 'running 中断应回 pending')
  assert.equal(after.attempts, 0, '崩溃恢复不计失败')
  // 补跑:nextRunAt 已过 → catchup
  const started = await queue.tick(new Date(Date.now() + 60_000))
  assert.equal(started.length, 1)
  assert.equal(started[0]?.trigger, 'catchup', '恢复后补跑应判 catchup')
  assert.equal(queue.get('t-1')?.status, 'done')
  // 二次重开:无未完成运行,不再恢复
  const queue2 = createTaskQueue({ stateDir: dir, executor: async () => ({ status: 'ok' }) })
  assert.equal(queue2.recoveredCount, 0, '恢复幂等:二次重开无恢复')
})

// ---------------------------------------------------------------------------
// 14b. 任务队列:onEvent 事件回调(任务管理 UI 的 DataBus/SSE 事件源)
// ---------------------------------------------------------------------------
await test('任务队列:onEvent:create/runNow 全链路事件发布,回调异常不阻断', async () => {
  const dir = freshDir('taskq-onevent')
  const events: string[] = []
  const queue = createTaskQueue({
    stateDir: dir,
    executor: async () => ({ status: 'ok', output: '完成' }),
    onEvent: (event) => events.push(event.kind),
  })
  const task = queue.create({ title: '事件任务', instructions: 'x' })
  assert.equal(events.at(-1), 'task.created', 'create 应发布 task.created')
  await queue.runNow(task.id)
  assert.equal(queue.get(task.id)?.status, 'pending', '手动任务成功后回 pending 可反复触发')
  assert.equal(queue.get(task.id)?.lastStatus, 'ok')
  // 顺序:task.updated(running) → run.started → run.finished → task.updated(回 pending)
  assert.deepEqual(events, ['task.created', 'task.updated', 'run.started', 'run.finished', 'task.updated'])
  // 回调抛异常不阻断队列(落盘仍生效)
  const queue2 = createTaskQueue({
    stateDir: dir,
    onEvent: () => {
      throw new Error('boom')
    },
  })
  const task2 = queue2.create({ title: '异常回调任务', instructions: 'x' })
  assert.ok(queue2.get(task2.id), '回调异常不阻断 create')
})

// ---------------------------------------------------------------------------
// 15. 任务队列:task_cancel + 四工具经模型调用(extension 注册)
// ---------------------------------------------------------------------------
await test('任务队列:task_cancel 取消 pending 任务', async () => {
  const dir = freshDir('taskq-cancel')
  const queue = createTaskQueue({ stateDir: dir })
  const task = queue.create({ title: '待取消', instructions: 'x' })
  const cancelled = queue.cancel(task.id)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.nextRunAt, null)
  // 取消后不再触发
  const started = await queue.tick(new Date(Date.now() + 60_000))
  assert.equal(started.length, 0, 'cancelled 任务不触发')
  // running 不可取消
  const task2 = queue.create({ title: '占位', instructions: 'x' })
  queue.get(task2.id)!.status = 'running' // 直接改内存模拟执行中
  assert.throws(() => queue.cancel(task2.id), /执行中/, 'running 任务应拒绝取消')
})

await test('任务队列:task_create/task_list/task_run/task_cancel 四工具经模型调用可用', async () => {
  const dir = freshDir('taskq-tools')
  const audit = createApprovalAudit({ stateDir: dir })
  const queue = createTaskQueue({ stateDir: dir, executor: async () => ({ status: 'ok', output: '完成' }) })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension, queue.extension] })
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage(
      [fauxToolCall('task_create', { title: '模型建的任务', instructions: '由模型创建', schedule: { kind: 'once', at: new Date(Date.now() - 30_000).toISOString() } })],
      { stopReason: 'toolUse' },
    ),
    fauxAssistantMessage([fauxToolCall('task_list', {})], { stopReason: 'toolUse' }),
    fauxAssistantMessage('任务管理完成'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '建一个任务并列出来' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  // 工具执行留审计
  assert.equal(execEntries(dir, 'task_create').length, 1, 'task_create 应执行 1 次')
  assert.equal(execEntries(dir, 'task_list').length, 1, 'task_list 应执行 1 次')
  assert.ok(!execEntries(dir, 'task_create')[0]?.isError, 'task_create 不应为错误')
  // 任务确实入队
  const created = queue.list().find((t) => t.title === '模型建的任务')
  assert.ok(created, '任务应已入队')
  // task_run 手动执行
  const run = await queue.runNow(created.id)
  assert.equal(run.status, 'ok')
  await app.close()
})

// ---------------------------------------------------------------------------
// 15b. 任务队列:PK-8 协作认领扩展(assignee/claimState/claimCriteria/createdBy)
// ---------------------------------------------------------------------------
await test('任务队列:PK-8 认领流转 open→claimed→done + task.claimed 事件落盘 + 幂等/抢占语义', async () => {
  const dir = freshDir('taskq-claim')
  const events: string[] = []
  const queue = createTaskQueue({
    stateDir: dir,
    executor: async () => ({ status: 'ok', output: '完成' }),
    onEvent: (e) => events.push(e.kind),
  })
  // 创建即带协作字段(宿主创建)
  const task = queue.create({
    title: '可认领任务',
    instructions: 'x',
    claimState: 'open',
    claimCriteria: '提交样品测评报告',
    createdBy: 'host',
  })
  assert.equal(task.claimState, 'open')
  assert.equal(task.assignee, undefined)
  // 零破坏:不带协作字段创建的任务,协作字段缺省(旧行为)
  const plain = queue.create({ title: '普通任务', instructions: 'x' })
  assert.equal(plain.claimState, undefined)
  assert.equal(plain.createdBy, undefined)
  // 认领:open → claimed
  const claimed = queue.claim(task.id, 'alice')
  assert.equal(claimed.claimState, 'claimed')
  assert.equal(claimed.assignee, 'alice')
  assert.equal(events.at(-1), 'task.claimed', 'claim 应发布 task.claimed')
  // 同 assignee 幂等
  queue.claim(task.id, 'alice')
  assert.equal(queue.get(task.id)?.assignee, 'alice')
  // 他人已认领 → 报错
  assert.throws(() => queue.claim(task.id, 'bob'), /已被 alice 认领/)
  // 未启用协作的任务也可认领(未定义 → claimed)
  const claimed2 = queue.claim(plain.id, 'carol')
  assert.equal(claimed2.claimState, 'claimed')
  // 执行成功 → 认领联动 claimed → done(执行语义不变:手动任务仍回 pending)
  await queue.runNow(task.id)
  assert.equal(queue.get(task.id)?.status, 'pending', '手动任务成功后回 pending(执行语义不变)')
  assert.equal(queue.get(task.id)?.claimState, 'done', '执行成功应联动认领闭环')
  // 认领完成后不可再认领
  assert.throws(() => queue.claim(task.id, 'dave'), /认领已完成/)
  // task.claimed 事件落盘(alice 首次 + alice 幂等 + carol = 3 条)
  const lines = readFileSync(join(dir, 'tasks.jsonl'), 'utf8').split('\n').filter((l) => l.trim())
  const claimedEvents = lines
    .map((l) => JSON.parse(l) as { kind: string })
    .filter((e) => e.kind === 'task.claimed')
  assert.equal(claimedEvents.length, 3, '应有 3 条 task.claimed 事件')
  // 重启恢复:重开后协作状态回读重建
  const queue2 = createTaskQueue({ stateDir: dir, executor: async () => ({ status: 'ok' }) })
  const restored = queue2.get(task.id)
  assert.equal(restored?.claimState, 'done', '重启回读认领闭环状态')
  assert.equal(restored?.assignee, 'alice', '重启回读 assignee')
  assert.equal(restored?.claimCriteria, '提交样品测评报告', '重启回读 claimCriteria')
  assert.equal(restored?.createdBy, 'host', '重启回读 createdBy')
})

await test('任务队列:PK-8 task_claim 工具经模型调用可用,task_list 可按 claimState 过滤', async () => {
  const dir = freshDir('taskq-claim-tool')
  const audit = createApprovalAudit({ stateDir: dir })
  const queue = createTaskQueue({ stateDir: dir, executor: async () => ({ status: 'ok', output: '完成' }) })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension, queue.extension] })
  assert.ok(app.faux)
  const hostTask = queue.create({ title: '宿主发布的协作任务', instructions: 'x', claimState: 'open', createdBy: 'host' })
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('task_claim', { id: hostTask.id })], { stopReason: 'toolUse' }),
    fauxAssistantMessage([fauxToolCall('task_list', { claimState: 'claimed' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('已认领并确认'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '认领这个任务' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  assert.equal(execEntries(dir, 'task_claim').length, 1, 'task_claim 应执行 1 次')
  assert.ok(!execEntries(dir, 'task_claim')[0]?.isError, 'task_claim 不应为错误')
  // 模型认领:assignee 缺省 agent;宿主创建的 createdBy 保持 host
  const t = queue.get(hostTask.id)
  assert.equal(t?.claimState, 'claimed')
  assert.equal(t?.assignee, 'agent', '工具认领 assignee 缺省 agent')
  assert.equal(t?.createdBy, 'host', '宿主创建 createdBy 保持 host')
  await app.close()
})

// ---------------------------------------------------------------------------
// 15c. 任务队列 native(m1-1):官方 defineDoc/defineTask 原语版,契约对齐旧 §9-15b
//      装配:createDurableApp 先建(静态装 audit)→ createTaskQueueNative(app.harness) → registry.install 后装
//      (registry 动态 _publish + 会话每轮 resolveAgent 动态取 installed,后装工具对 root 可见)
//      差异:service 方法全 async;元数据真相源在 state.sqlite(session 单例 Doc);崩溃恢复经事务直改 Doc 模拟
// ---------------------------------------------------------------------------
async function nativeQueue(
  dir: string,
  opts?: { executor?: TaskExecutor; onEvent?: (event: { kind: string }) => void; retryDelayMs?: number },
): Promise<{ app: Awaited<ReturnType<typeof createDurableApp>>; queue: Awaited<ReturnType<typeof createTaskQueueNative>> }> {
  const app = await createDurableApp({ stateDir: dir })
  const queue = await createTaskQueueNative(app.harness, {
    stateDir: dir,
    ...(opts?.executor ? { executor: opts.executor } : {}),
    ...(opts?.onEvent ? { onEvent: opts.onEvent } : {}),
    ...(opts?.retryDelayMs !== undefined ? { retryDelayMs: opts.retryDelayMs } : {}),
  })
  // 任务定义经 extension.tasks 注册后调度器才能解析 kind;装配顺序同 CLI(先装后跑)
  app.registry.install(queue.extension)
  return { app, queue }
}

await test('任务队列 native:手动任务 runNow ok 反复触发,事件顺序/落盘对齐旧版', async () => {
  const dir = freshDir('taskq-native-manual')
  const events: string[] = []
  const { app, queue } = await nativeQueue(dir, {
    executor: async () => ({ status: 'ok', output: '跑完了' }),
    onEvent: (e) => events.push(e.kind),
  })
  const task = await queue.create({ title: '手动任务', instructions: '做点事' })
  assert.equal(task.schedule, null, '无 schedule = 手动任务')
  assert.equal(task.nextRunAt, null, '手动任务不自动调度')
  const run = await queue.runNow(task.id)
  assert.equal(run.trigger, 'manual')
  assert.equal(run.status, 'ok')
  const after = await queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'pending', '手动任务成功后应保持 pending(可反复触发)')
  assert.equal(after.runCount, 1)
  assert.equal(after.lastStatus, 'ok')
  // 事件顺序对齐旧版:created + updated(running) + run.started + run.finished + updated(回 pending)
  assert.deepEqual(events, ['task.created', 'task.updated', 'run.started', 'run.finished', 'task.updated'])
  // tasks.jsonl 审计流落盘
  const kinds = readFileSync(join(dir, 'tasks.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => (JSON.parse(l) as Record<string, unknown>).kind)
  assert.ok(kinds.includes('task.created') && kinds.includes('run.started') && kinds.includes('run.finished'), `审计流应含三类事件,实际:${kinds}`)
  // 再次手动触发
  const run2 = await queue.runNow(task.id)
  assert.equal(run2.status, 'ok')
  assert.equal((await queue.get(task.id))?.runCount, 2, '手动任务可反复触发')
  await app.close()
})

await test('任务队列 native:once 过期 catchup 补跑 + 未来 schedule 触发 + done 不再调度', async () => {
  const dir = freshDir('taskq-native-once')
  const { app, queue } = await nativeQueue(dir, { executor: async () => ({ status: 'ok', output: '补跑完成' }) })
  const past = new Date(Date.now() - 60_000).toISOString()
  const task = await queue.create({ title: '过期单次', instructions: '补我', schedule: { kind: 'once', at: past } })
  const started = await queue.tick(new Date())
  assert.equal(started.length, 1, '应触发 1 次运行')
  assert.equal(started[0]?.trigger, 'catchup', 'nextRunAt 早于进程启动应判 catchup')
  assert.equal(started[0]?.status, 'ok')
  assert.equal((await queue.get(task.id))?.status, 'done', 'once 任务成功即完成')
  const again = await queue.tick(new Date(Date.now() + 120_000))
  assert.equal(again.length, 0, 'done 任务不再调度')
  // 未来 at:先不触发,到期后 schedule(非 catchup)
  const future = new Date(Date.now() + 30_000).toISOString()
  const t2 = await queue.create({ title: '未来单次', instructions: '等我', schedule: { kind: 'once', at: future } })
  const early = await queue.tick(new Date())
  assert.equal(early.length, 0, '未到期不应触发')
  const started2 = await queue.tick(new Date(Date.now() + 60_000))
  assert.equal(started2.length, 1)
  assert.equal(started2[0]?.trigger, 'schedule', '进程内正常到期应判 schedule')
  assert.equal((await queue.get(t2.id))?.status, 'done')
  await app.close()
})

await test('任务队列 native:cron nextRunAt 对齐 + 成功重排 + 无效 cron 创建即隔离', async () => {
  const dir = freshDir('taskq-native-cron')
  const { app, queue } = await nativeQueue(dir, { executor: async () => ({ status: 'ok' }) })
  const task = await queue.create({ title: '周期任务', instructions: '每 5 分钟', schedule: { kind: 'cron', cron: '*/5 * * * *' } })
  const now = new Date()
  const expected = new Date(now.getTime())
  expected.setSeconds(0, 0)
  do {
    expected.setMinutes(expected.getMinutes() + 1)
  } while (expected.getMinutes() % 5 !== 0)
  assert.equal(task.nextRunAt, expected.toISOString(), 'nextRunAt 应为下一个 5 分钟倍数')
  const started = await queue.tick(new Date(expected.getTime() + 1000))
  assert.equal(started.length, 1)
  const after = await queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'pending', 'cron 任务成功后回 pending')
  assert.equal(after.runCount, 1)
  const expected2 = new Date(expected.getTime())
  expected2.setMinutes(expected2.getMinutes() + 5)
  assert.equal(after.nextRunAt, expected2.toISOString(), '成功后应重排到下一个匹配点')
  // 无效 cron:创建即隔离
  const bad = await queue.create({ title: '坏 cron', instructions: 'x', schedule: { kind: 'cron', cron: '99 * * * *' } })
  assert.equal(bad.status, 'quarantined', '分钟字段 99 越界应创建即隔离')
  assert.equal(bad.nextRunAt, null)
  await app.close()
})

await test('任务队列 native:失败重试链耗尽 failed + 手动重试成功恢复', async () => {
  const dir = freshDir('taskq-native-retry')
  let calls = 0
  const { app, queue } = await nativeQueue(dir, {
    executor: async () => {
      calls++
      if (calls <= 2) return { status: 'error', error: `第${calls}次失败` }
      return { status: 'ok', output: '第三次成功' }
    },
    retryDelayMs: 0,
  })
  const past = new Date(Date.now() - 60_000).toISOString()
  const task = await queue.create({ title: '重试任务', instructions: '会失败两次', schedule: { kind: 'once', at: past }, maxAttempts: 2 })
  const started = await queue.tick(new Date())
  assert.equal(started.length, 2, `应共运行 2 次,实际 ${started.length}`)
  assert.ok(started.every((r) => r.trigger === 'catchup' || r.trigger === 'schedule'))
  const after = await queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'failed', 'attempts 耗尽应为 failed')
  assert.equal(after.attempts, 2)
  assert.equal(after.failStreak, 1)
  assert.equal(after.lastStatus, 'error')
  assert.ok(after.lastError?.includes('第2次失败'), '应保留最后错误')
  const again = await queue.tick(new Date(Date.now() + 120_000))
  assert.equal(again.length, 0, 'failed 的 once 任务不再自动调度')
  // 手动重试:attempts/failStreak 清零,成功
  const run = await queue.runNow(task.id)
  assert.equal(run.status, 'ok')
  const final = await queue.get(task.id)
  assert.ok(final)
  assert.equal(final.status, 'done')
  assert.equal(final.attempts, 0, '手动重试应清零 attempts')
  assert.equal(final.failStreak, 0)
  await app.close()
})

await test('任务队列 native:denied 直隔离 + 连败轮数达阈值隔离', async () => {
  const dir = freshDir('taskq-native-denied')
  let calls = 0
  const d1 = await nativeQueue(dir, {
    executor: async () => {
      calls++
      return { status: 'denied', error: '审批拒绝' }
    },
    retryDelayMs: 0,
  })
  const task = await d1.queue.create({ title: '被拒任务', instructions: 'x' })
  const run = await d1.queue.runNow(task.id)
  assert.equal(run.status, 'denied')
  assert.equal(calls, 1, 'denied 不应重试')
  const after = await d1.queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'quarantined', 'denied 应直接隔离')
  assert.ok(after.lastError?.includes('审批拒绝'))
  await d1.app.close()
  // 连败隔离
  const dir2 = freshDir('taskq-native-streak')
  const d2 = await nativeQueue(dir2, { executor: async () => ({ status: 'error', error: '总失败' }), retryDelayMs: 0 })
  const t2 = await d2.queue.create({
    title: '连败任务',
    instructions: 'x',
    schedule: { kind: 'cron', cron: '*/5 * * * *' },
    maxAttempts: 1,
    quarantineAfterRounds: 2,
  })
  const due1 = new Date((t2.nextRunAt ? Date.parse(t2.nextRunAt) : Date.now()) + 1000)
  const r1 = await d2.queue.tick(due1)
  assert.equal(r1.length, 1)
  let a1 = await d2.queue.get(t2.id)
  assert.ok(a1)
  assert.equal(a1.status, 'pending', 'failStreak=1 未达阈值,重排续跑')
  assert.equal(a1.failStreak, 1)
  const due2 = new Date((a1.nextRunAt ? Date.parse(a1.nextRunAt) : due1.getTime()) + 1000)
  const r2 = await d2.queue.tick(due2)
  assert.equal(r2.length, 1)
  const a2 = await d2.queue.get(t2.id)
  assert.ok(a2)
  assert.equal(a2.status, 'quarantined', '连续 2 轮全败应隔离')
  assert.equal(a2.nextRunAt, null, '隔离后不再调度')
  await d2.app.close()
})

await test('任务队列 native:崩溃恢复 running→pending 不计失败 + catchup 补跑 + 恢复幂等', async () => {
  const dir = freshDir('taskq-native-crash')
  // 第一段:建 once 任务后经事务直改 Doc 置 running(模拟进程中断,绕过 executeRun)
  const s1 = await nativeQueue(dir, { executor: async () => ({ status: 'ok' }) })
  const past = new Date(Date.now() - 60_000).toISOString()
  const task = await s1.queue.create({ title: '中断任务', instructions: 'x', schedule: { kind: 'once', at: past } })
  await s1.app.harness.commit(async (tx) => {
    const doc = await tx.doc(TaskQueueStoreDoc)
    doc.tasks[task.id].status = 'running'
  }, ctx)
  await s1.app.close()
  // 第二段:重开 → 构造时恢复 1 个 running → pending,补跑判 catchup
  const s2 = await nativeQueue(dir, { executor: async () => ({ status: 'ok' }) })
  assert.equal(s2.queue.recoveredCount, 1, '应恢复 1 个中断任务')
  const after = await s2.queue.get(task.id)
  assert.ok(after)
  assert.equal(after.status, 'pending', 'running 中断应回 pending')
  assert.equal(after.attempts, 0, '崩溃恢复不计失败')
  const started = await s2.queue.tick(new Date(Date.now() + 60_000))
  assert.equal(started.length, 1)
  assert.equal(started[0]?.trigger, 'catchup', '恢复后补跑应判 catchup')
  assert.equal((await s2.queue.get(task.id))?.status, 'done')
  await s2.app.close()
  // 第三段:无未完成运行,恢复幂等
  const s3 = await nativeQueue(dir, { executor: async () => ({ status: 'ok' }) })
  assert.equal(s3.queue.recoveredCount, 0, '恢复幂等:二次重开无恢复')
  await s3.app.close()
})

await test('任务队列 native:cancel 生效/不触发/running 拒绝 + onEvent 异常回调不阻断', async () => {
  const dir = freshDir('taskq-native-cancel')
  const { app, queue } = await nativeQueue(dir)
  const task = await queue.create({ title: '待取消', instructions: 'x' })
  const cancelled = await queue.cancel(task.id)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.nextRunAt, null)
  const started = await queue.tick(new Date(Date.now() + 60_000))
  assert.equal(started.length, 0, 'cancelled 任务不触发')
  // running 不可取消(事务置 running 模拟执行中)
  const task2 = await queue.create({ title: '占位', instructions: 'x' })
  await app.harness.commit(async (tx) => {
    const doc = await tx.doc(TaskQueueStoreDoc)
    doc.tasks[task2.id].status = 'running'
  }, ctx)
  await assert.rejects(() => queue.cancel(task2.id), /执行中/, 'running 任务应拒绝取消')
  await app.close()
  // onEvent 异常不阻断(落盘仍生效)
  const dir2 = freshDir('taskq-native-onevent-throw')
  const s2 = await nativeQueue(dir2, { onEvent: () => { throw new Error('boom') } })
  const task2x = await s2.queue.create({ title: '异常回调任务', instructions: 'x' })
  assert.ok(await s2.queue.get(task2x.id), '回调异常不阻断 create')
  await s2.app.close()
})

await test('任务队列 native:PK-8 认领流转 + task.claimed 事件 + 重启 Doc 回读协作字段', async () => {
  const dir = freshDir('taskq-native-claim')
  const events: string[] = []
  const s1 = await nativeQueue(dir, {
    executor: async () => ({ status: 'ok', output: '完成' }),
    onEvent: (e) => events.push(e.kind),
  })
  const task = await s1.queue.create({
    title: '可认领任务',
    instructions: 'x',
    claimState: 'open',
    claimCriteria: '提交样品测评报告',
    createdBy: 'host',
  })
  assert.equal(task.claimState, 'open')
  assert.equal(task.assignee, undefined)
  // 不带协作字段创建:协作字段缺省(零破坏)
  const plain = await s1.queue.create({ title: '普通任务', instructions: 'x' })
  assert.equal(plain.claimState, undefined)
  assert.equal(plain.createdBy, undefined)
  // 认领:open → claimed
  const claimed = await s1.queue.claim(task.id, 'alice')
  assert.equal(claimed.claimState, 'claimed')
  assert.equal(claimed.assignee, 'alice')
  assert.equal(events.at(-1), 'task.claimed', 'claim 应发布 task.claimed')
  // 同 assignee 幂等;他人已认领 → 报错
  await s1.queue.claim(task.id, 'alice')
  assert.equal((await s1.queue.get(task.id))?.assignee, 'alice')
  await assert.rejects(() => s1.queue.claim(task.id, 'bob'), /已被 alice 认领/)
  // 执行成功 → 认领联动 claimed → done(执行语义不变:手动任务仍回 pending)
  await s1.queue.runNow(task.id)
  assert.equal((await s1.queue.get(task.id))?.status, 'pending', '手动任务成功后回 pending(执行语义不变)')
  assert.equal((await s1.queue.get(task.id))?.claimState, 'done', '执行成功应联动认领闭环')
  await assert.rejects(() => s1.queue.claim(task.id, 'dave'), /认领已完成/)
  // task.claimed 事件落盘(alice 首次 + alice 幂等 = 2 条)
  const lines = readFileSync(join(dir, 'tasks.jsonl'), 'utf8').split('\n').filter((l) => l.trim())
  const claimedEvents = lines.map((l) => JSON.parse(l) as { kind: string }).filter((e) => e.kind === 'task.claimed')
  assert.equal(claimedEvents.length, 2, '应有 2 条 task.claimed 事件')
  await s1.app.close()
  // 重启回读:协作状态经官方 Doc 恢复
  const s2 = await nativeQueue(dir, { executor: async () => ({ status: 'ok' }) })
  const restored = await s2.queue.get(task.id)
  assert.equal(restored?.claimState, 'done', '重启回读认领闭环状态')
  assert.equal(restored?.assignee, 'alice', '重启回读 assignee')
  assert.equal(restored?.claimCriteria, '提交样品测评报告', '重启回读 claimCriteria')
  assert.equal(restored?.createdBy, 'host', '重启回读 createdBy')
  await s2.app.close()
})

await test('任务队列 native:task_create/task_list 工具经模型调用可用(后装 extension)', async () => {
  const dir = freshDir('taskq-native-tools')
  const audit = createApprovalAudit({ stateDir: dir })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension] })
  const queue = await createTaskQueueNative(app.harness, { stateDir: dir, executor: async () => ({ status: 'ok', output: '完成' }) })
  app.registry.install(queue.extension)
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage(
      [fauxToolCall('task_create', { title: '模型建的任务', instructions: '由模型创建', schedule: { kind: 'once', at: new Date(Date.now() - 30_000).toISOString() } })],
      { stopReason: 'toolUse' },
    ),
    fauxAssistantMessage([fauxToolCall('task_list', {})], { stopReason: 'toolUse' }),
    fauxAssistantMessage('任务管理完成'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '建一个任务并列出来' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  assert.equal(execEntries(dir, 'task_create').length, 1, 'task_create 应执行 1 次')
  assert.equal(execEntries(dir, 'task_list').length, 1, 'task_list 应执行 1 次')
  assert.ok(!execEntries(dir, 'task_create')[0]?.isError, 'task_create 不应为错误')
  const created = (await queue.list()).find((t) => t.title === '模型建的任务')
  assert.ok(created, '任务应已入队')
  // task_run 手动执行
  const run = await queue.runNow(created.id)
  assert.equal(run.status, 'ok')
  await app.close()
})

await test('任务队列 native:task_claim 工具经模型调用 + task_list 按 claimState 过滤(后装 extension)', async () => {
  const dir = freshDir('taskq-native-claim-tool')
  const audit = createApprovalAudit({ stateDir: dir })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension] })
  const queue = await createTaskQueueNative(app.harness, { stateDir: dir, executor: async () => ({ status: 'ok', output: '完成' }) })
  app.registry.install(queue.extension)
  assert.ok(app.faux)
  const hostTask = await queue.create({ title: '宿主发布的协作任务', instructions: 'x', claimState: 'open', createdBy: 'host' })
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('task_claim', { id: hostTask.id })], { stopReason: 'toolUse' }),
    fauxAssistantMessage([fauxToolCall('task_list', { claimState: 'claimed' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('已认领并确认'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '认领这个任务' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  assert.equal(execEntries(dir, 'task_claim').length, 1, 'task_claim 应执行 1 次')
  assert.ok(!execEntries(dir, 'task_claim')[0]?.isError, 'task_claim 不应为错误')
  // 模型认领:assignee 缺省 agent;宿主创建的 createdBy 保持 host
  const t = await queue.get(hostTask.id)
  assert.equal(t?.claimState, 'claimed')
  assert.equal(t?.assignee, 'agent', '工具认领 assignee 缺省 agent')
  assert.equal(t?.createdBy, 'host', '宿主创建 createdBy 保持 host')
  await app.close()
})

// ---------------------------------------------------------------------------
// 16. draft-gate M1:待审草稿闸门(恢复/投递/拒绝/edit 重审/渲染)
// ---------------------------------------------------------------------------
await test('draft-gate:入队落盘,重启回读恢复 pending,序号不冲突;TTL 默认禁用/启用可清扫', async () => {
  const dir = freshDir('draft-recover')
  const g1 = createDraftGate({ stateDir: dir })
  const d = await g1.enqueue({
    kind: 'crm.followup',
    templateId: 'followup.v1',
    rendered: { channel: 'email', subject: '跟进', body: 'hello' },
    variables: { name: 'Tom' },
    source: { ruleId: 'r1', memoryRefs: ['m1'] },
  })
  assert.equal(d.status, 'pending')
  assert.ok(d.id.startsWith('d-'), `id 应为 d-<seq>,实际:${d.id}`)
  assert.ok(typeof d.createdAt === 'number')
  const g2 = createDraftGate({ stateDir: dir })
  const restored = g2.get(d.id)
  assert.ok(restored, '重启后草稿应恢复')
  assert.equal(restored?.status, 'pending')
  assert.equal(restored?.rendered.body, 'hello')
  assert.equal(restored?.source.ruleId, 'r1')
  const d2 = await g2.enqueue({ kind: 'crm.followup', rendered: { channel: 'email', body: 'x' }, variables: {}, source: {} })
  assert.notEqual(d2.id, d.id, '序号恢复后新 id 不冲突')
  // TTL 默认 0:清扫无操作
  assert.equal(g2.expireSweep(Date.now() + 60_000).length, 0, 'ttlMs 默认 0 时清扫应无操作')
  // TTL 启用:超时 pending → expired 终态
  const ttlDir = freshDir('draft-ttl')
  const gTtl = createDraftGate({ stateDir: ttlDir, ttlMs: 1000 })
  const dt = await gTtl.enqueue({ kind: 'crm.followup', rendered: { channel: 'email', body: 'b' }, variables: {}, source: {} })
  assert.equal(gTtl.expireSweep(Date.now() + 2000).length, 1, '超时 pending 应被清扫')
  assert.equal(gTtl.get(dt.id)?.status, 'expired')
  await assert.rejects(() => gTtl.approve(dt.id, 'x'), /仅 pending/)
})

await test('draft-gate:approve→deliver 置 sent;未批准直投被拒;幂等;sent 后不可再 approve;投递器抛错保持 approved', async () => {
  const dir = freshDir('draft-deliver')
  const delivered: string[] = []
  const g = createDraftGate({ stateDir: dir, deliverer: (d) => { delivered.push(d.id) } })
  const d = await g.enqueue({ kind: 'crm.followup', rendered: { channel: 'email', body: 'b' }, variables: {}, source: {} })
  await assert.rejects(() => g.deliver(d.id), /未获批准/)
  const a = await g.approve(d.id, 'haydon')
  assert.equal(a.status, 'approved')
  assert.equal(a.decidedBy, 'haydon')
  assert.ok(a.decidedAt)
  const s = await g.deliver(d.id)
  assert.equal(s.status, 'sent')
  assert.equal(delivered.length, 1, '投递器应被调用一次')
  await g.deliver(d.id)
  assert.equal(delivered.length, 1, 'deliver 幂等:已 sent 不重复投递')
  await assert.rejects(() => g.approve(d.id, 'x'), /仅 pending/)
  // 投递器抛错保持 approved(可重试)
  const dir2 = freshDir('draft-deliver-throw')
  let attempts = 0
  const g2 = createDraftGate({
    stateDir: dir2,
    deliverer: () => {
      attempts++
      if (attempts === 1) throw new Error('smtp down')
    },
  })
  const d2 = await g2.enqueue({ kind: 'crm.followup', rendered: { channel: 'email', body: 'b' }, variables: {}, source: {} })
  await g2.approve(d2.id, 'haydon')
  await assert.rejects(() => g2.deliver(d2.id), /smtp down/)
  assert.equal(g2.get(d2.id)?.status, 'approved', '投递器抛错应保持 approved')
  assert.equal((await g2.deliver(d2.id)).status, 'sent', '修复后重试投递成功')
})

await test('draft-gate:reject 终态留痕(onDecided 审计/decidedBy),不可再动', async () => {
  const dir = freshDir('draft-reject')
  const decisions: Array<{ id: string; status: string; by: string }> = []
  const g = createDraftGate({
    stateDir: dir,
    onDecided: (d) => decisions.push({ id: d.id, status: d.status, by: d.decidedBy ?? '' }),
  })
  const d = await g.enqueue({ kind: 'crm.followup', rendered: { channel: 'email', body: 'b' }, variables: {}, source: {} })
  const r = await g.reject(d.id, 'candy')
  assert.equal(r.status, 'rejected')
  assert.equal(r.decidedBy, 'candy')
  assert.ok(r.decidedAt)
  assert.equal(decisions.length, 1, 'onDecided 应触发一次')
  assert.equal(decisions[0]?.status, 'rejected')
  assert.equal(decisions[0]?.by, 'candy')
  await assert.rejects(() => g.approve(d.id, 'x'), /仅 pending/)
  await assert.rejects(() => g.reject(d.id, 'x'), /仅 pending/)
  await assert.rejects(() => g.edit(d.id, 'new'), /仅 pending/)
  await assert.rejects(() => g.deliver(d.id), /未获批准/)
})

await test('draft-gate:edit 修正正文回 pending 重审,重启恢复 edited 正文,再批准投递', async () => {
  const dir = freshDir('draft-edit')
  const delivered: string[] = []
  const g1 = createDraftGate({ stateDir: dir, deliverer: (d) => { delivered.push(d.id) } })
  const d = await g1.enqueue({ kind: 'crm.followup', rendered: { channel: 'email', body: '原文' }, variables: {}, source: {} })
  const e = await g1.edit(d.id, '修正后正文')
  assert.equal(e.rendered.body, '修正后正文')
  assert.equal(e.status, 'pending', 'edit 后仍 pending 等审')
  assert.equal(e.createdAt, d.createdAt, 'createdAt 不变')
  const g2 = createDraftGate({ stateDir: dir, deliverer: (d) => { delivered.push(d.id) } })
  assert.equal(g2.get(d.id)?.rendered.body, '修正后正文', '重启恢复 edited 正文')
  await g2.approve(d.id, 'haydon')
  const s = await g2.deliver(d.id)
  assert.equal(s.status, 'sent')
  assert.ok(delivered.includes(d.id))
})

await test('draft-gate:renderTemplate 正常替换/缺失空串/防二次解析', async () => {
  const g = createDraftGate({ stateDir: freshDir('draft-render') })
  assert.equal(g.renderTemplate('你好 {{name}},订单 {{order}}', { name: 'Tom', order: 'A1' }), '你好 Tom,订单 A1')
  assert.equal(g.renderTemplate('你好 {{name}},订单 {{order}}', { name: 'Tom' }), '你好 Tom,订单 ')
  assert.equal(g.renderTemplate('正文 {{inject}} 结尾', { inject: '{{evil}}' }), '正文 {{evil}} 结尾')
  assert.equal(g.renderTemplate('你好 {{ name }}', { name: 'Tom' }), '你好 Tom')
})

// ---------------------------------------------------------------------------
// 17. draft-gate M2:生成器注册 + outbox 投递器 + 模型工具(人工红线)
// ---------------------------------------------------------------------------
await test('draft-gate M2:registerGenerator + scan 渲染入队(模板渲染/to 透传/直写正文)', async () => {
  const dir = freshDir('draft-m2-scan')
  const g = createDraftGate({ stateDir: dir })
  g.registerGenerator('crm.followup', (): DraftSeed[] => [
    {
      kind: 'crm.followup',
      templateId: 'followup.v1',
      channel: 'email',
      to: '{{email}}',
      subject: 'Hi {{name}}',
      body: '你好 {{name}},订单 {{order}}',
      variables: { name: 'Tom', order: 'A1', email: 'tom@x.com' },
      source: { ruleId: 'r1' },
    },
    {
      kind: 'crm.followup',
      channel: 'telegram',
      body: 'LLM 直写正文,无模板变量',
      variables: {},
    },
  ])
  const created = await g.scan('crm.followup')
  assert.equal(created.length, 2, '应入队 2 条草稿')
  const [a, b] = created
  assert.equal(a.status, 'pending', 'scan 产物为 pending 等审')
  assert.equal(a.rendered.channel, 'email')
  assert.equal(a.rendered.to, 'tom@x.com', 'to 应渲染模板')
  assert.equal(a.rendered.subject, 'Hi Tom')
  assert.equal(a.rendered.body, '你好 Tom,订单 A1')
  assert.equal(a.source.ruleId, 'r1')
  assert.equal(b.rendered.body, 'LLM 直写正文,无模板变量', '直写正文原样入队')
  assert.equal(b.rendered.to, undefined, '未提供 to 保持 undefined')
  assert.equal(b.source.ruleId, undefined)
  // 重启恢复 scan 产物
  const g2 = createDraftGate({ stateDir: dir })
  assert.equal((await g2.list()).length, 2, '重启后草稿恢复')
  assert.equal(g2.get(a.id)?.rendered.to, 'tom@x.com')
  // 同 kind 重复注册覆盖
  g2.registerGenerator('crm.followup', () => [])
  assert.equal((await g2.scan('crm.followup')).length, 0, '覆盖后返回空')
})

await test('draft-gate M2:scan 未注册 kind 抛错;生成器抛错上抛不入队', async () => {
  const g = createDraftGate({ stateDir: freshDir('draft-m2-noreg') })
  await assert.rejects(() => g.scan('nope'), /未注册草稿生成器/)
  g.registerGenerator('bad', () => {
    throw new Error('业务数据源不可用')
  })
  await assert.rejects(() => g.scan('bad'), /业务数据源不可用/)
  assert.equal((await g.list()).length, 0, '生成器抛错不应产生草稿')
})

await test('draft-gate M2:draft_scan/draft_list/draft_show 经模型调用可用;审批四操作非模型工具(人工红线)', async () => {
  const dir = freshDir('draft-m2-tools')
  const g = createDraftGate({ stateDir: dir })
  g.registerGenerator('crm.followup', () => [
    {
      kind: 'crm.followup',
      channel: 'email',
      to: 'tom@x.com',
      subject: 'Hi Tom',
      body: '你好 Tom',
      variables: { name: 'Tom' },
    },
  ])
  const app = await createDurableApp({ stateDir: dir, extensions: [createApprovalAudit({ stateDir: dir }).extension, g.extension] })
  assert.ok(app.faux)
  // 人工红线:registry 不含审批/投递工具
  const names = app.registry.snapshot().tools().map((e) => e.tool.name)
  for (const t of ['draft_scan', 'draft_list', 'draft_show']) {
    assert.ok(names.includes(t), `registry 应含 ${t}`)
  }
  for (const t of ['draft_approve', 'draft_reject', 'draft_edit', 'draft_deliver']) {
    assert.ok(!names.includes(t), `registry 不应含 ${t}(人工决策红线)`)
  }
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('draft_scan', { kind: 'crm.followup' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage([fauxToolCall('draft_list', { status: 'pending' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage([fauxToolCall('draft_show', { id: 'd-1' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('扫描完成,草稿待人工审批'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '扫描生成草稿并列出来看看' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  assert.equal(execEntries(dir, 'draft_scan').length, 1, 'draft_scan 应执行 1 次')
  assert.equal(execEntries(dir, 'draft_list').length, 1, 'draft_list 应执行 1 次')
  assert.equal(execEntries(dir, 'draft_show').length, 1, 'draft_show 应执行 1 次')
  assert.ok(!execEntries(dir, 'draft_scan')[0]?.isError, 'draft_scan 不应为错误')
  // 模型扫描产出的草稿仍在 pending,等人工审批
  const pending = await g.list({ status: 'pending' })
  assert.equal(pending.length, 1)
  assert.equal(pending[0]?.rendered.to, 'tom@x.com')
  await app.close()
})

await test('draft-gate M2:createOutboxDeliverer 全链路:scan → approve → deliver 落盘 outbox JSON', async () => {
  const dir = freshDir('draft-m2-outbox')
  const g = createDraftGate({ stateDir: dir, deliverer: createOutboxDeliverer(dir) })
  g.registerGenerator('crm.followup', () => [
    {
      kind: 'crm.followup',
      channel: 'email',
      to: '{{email}}',
      subject: 'Hi {{name}}',
      body: '你好 {{name}}',
      variables: { name: 'Tom', email: 'tom@x.com' },
      source: { ruleId: 'r1' },
    },
  ])
  const [draft] = await g.scan('crm.followup')
  await assert.rejects(() => g.deliver(draft.id), /未获批准/, '审批闸门:未批准不可投递')
  await g.approve(draft.id, 'haydon')
  const sent = await g.deliver(draft.id)
  assert.equal(sent.status, 'sent')
  const outboxDir = join(dir, 'outbox')
  const files = readdirSync(outboxDir)
  assert.equal(files.length, 1, 'outbox 应落盘 1 个文件')
  const record = JSON.parse(readFileSync(join(outboxDir, files[0]!), 'utf8')) as Record<string, unknown>
  assert.equal(record.draftId, draft.id)
  assert.equal(record.channel, 'email')
  assert.equal(record.to, 'tom@x.com')
  assert.equal(record.subject, 'Hi Tom')
  assert.equal(record.body, '你好 Tom')
  assert.equal(record.mock, true, 'MOCK 标记(不真发)')
  // 幂等:重复 deliver 不再落盘
  await g.deliver(draft.id)
  assert.equal(readdirSync(outboxDir).length, 1, '幂等:不重复落盘')
})

await test('draft-gate M2:task-queue 桥接 —— 任务到期 executor 调 scan 定时生成草稿', async () => {
  const dir = freshDir('draft-m2-taskq')
  const g = createDraftGate({ stateDir: dir, deliverer: createOutboxDeliverer(dir) })
  g.registerGenerator('crm.followup', () => [
    {
      kind: 'crm.followup',
      channel: 'email',
      to: 'tom@x.com',
      body: '定时扫描生成的跟进草稿',
      variables: {},
    },
  ])
  const queue = createTaskQueue({
    stateDir: dir,
    executor: async () => {
      await g.scan('crm.followup')
      return { status: 'ok', output: '草稿已生成待审' }
    },
  })
  const task = queue.create({
    title: '每日跟进扫描',
    instructions: '扫描 CRM 生成跟进草稿(仅生成待审,不投递)',
    schedule: { kind: 'once', at: new Date(Date.now() - 30_000).toISOString() },
  })
  const run = await queue.runNow(task.id)
  assert.equal(run.status, 'ok')
  const pending = await g.list({ status: 'pending' })
  assert.equal(pending.length, 1, '任务执行后应产生 1 条待审草稿')
  assert.equal(pending[0]?.rendered.body, '定时扫描生成的跟进草稿')
  // 全链路:人工批准 → outbox 投递
  await g.approve(pending[0]!.id, 'haydon')
  assert.equal((await g.deliver(pending[0]!.id)).status, 'sent')
  assert.equal(readdirSync(join(dir, 'outbox')).length, 1, '审批后经 outbox 投递落盘')
})

// ---------------------------------------------------------------------------
// 18. message-gateway:渠道目录 + 收发 + 水位线 + 模型工具只读红线(频道模块)
// ---------------------------------------------------------------------------

await test('message-gateway:缺省三平台目录,收发/未读水位线,未知渠道拒绝', async () => {
  const dir = freshDir('gw-basic')
  const gw = createMessageGateway({ stateDir: dir })
  const ids = gw.channels().map((c) => c.id).sort()
  assert.deepEqual(ids, ['slack', 'wecom', 'whatsapp'], '缺省目录 = 三平台 mock 占位')
  assert.ok(gw.channels().every((c) => c.status === 'mock'), '缺省全部 mock(零业务红线)')

  gw.simulateInbound('whatsapp', '您好,想咨询 LED 台灯库存', '+8613800001234')
  gw.simulateInbound('whatsapp', '还在吗?', '+8613800001234')
  gw.send('whatsapp', '您好!现货充足,稍后发报价单', '+8613800001234')
  assert.equal(gw.unread('whatsapp'), 2, '未读 = 水位线之上的入站数(外发不计入)')
  assert.equal(gw.history('whatsapp').length, 3, '历史含双向消息')
  assert.equal(gw.history('whatsapp')[0]?.direction, 'in', '时间正序(旧→新)')

  gw.markRead('whatsapp')
  assert.equal(gw.unread('whatsapp'), 0, 'markRead 推进水位线,未读清零')
  gw.simulateInbound('whatsapp', '新消息', '+8613800001234')
  assert.equal(gw.unread('whatsapp'), 1, '已读后新入站重新计数')
  assert.equal(gw.unread('wecom'), 0, '水位线按渠道隔离')

  assert.throws(() => gw.send('telegram', 'x'), /未知渠道/, '未知渠道外发直接抛错(不静默死信)')
  assert.throws(() => gw.simulateInbound('telegram', 'x'), /未知渠道/)
  assert.throws(() => gw.markRead('telegram'), /未知渠道/)
})

await test('message-gateway:重启回读 —— 历史/水位线/seq 均恢复,新消息不冲突', async () => {
  const dir = freshDir('gw-restart')
  const gw1 = createMessageGateway({ stateDir: dir })
  gw1.simulateInbound('slack', 'deploy done', 'ci-bot')
  gw1.send('slack', '收到,辛苦', 'ci-bot')
  gw1.simulateInbound('slack', 'one more', 'ci-bot')
  gw1.markRead('slack')
  const lastSeq = gw1.history('slack').slice(-1)[0]!.seq

  // 重启:同 stateDir 重建
  const gw2 = createMessageGateway({ stateDir: dir })
  assert.equal(gw2.history('slack').length, 3, '历史回读完整')
  assert.equal(gw2.unread('slack'), 0, '水位线回读:已读状态不漂移')
  const m = gw2.simulateInbound('slack', 'restart 后的新消息', 'ci-bot')
  assert.ok(m.seq > lastSeq, 'seq 从最大值恢复,全局单调不冲突')
  assert.equal(gw2.unread('slack'), 1, '重启后新入站正常计数')
})

await test('message-gateway:模型工具只读红线 —— channel_list/channel_history 可用,收发/标已读非模型工具', async () => {
  const dir = freshDir('gw-tools')
  const gw = createMessageGateway({ stateDir: dir })
  gw.simulateInbound('wecom', '订单 8831 已发货?', 'worker-01')
  // 审计执行条目由 approval-audit 扩展落 audit.jsonl(与 draft-gate 工具测试同构)
  const app = await createDurableApp({ stateDir: dir, extensions: [createApprovalAudit({ stateDir: dir }).extension, gw.extension] })
  assert.ok(app.faux)
  const names = app.registry.snapshot().tools().map((e) => e.tool.name)
  for (const t of ['channel_list', 'channel_history']) {
    assert.ok(names.includes(t), `registry 应含 ${t}`)
  }
  for (const t of ['channel_send', 'channel_simulate', 'channel_mark_read']) {
    assert.ok(!names.includes(t), `registry 不应含 ${t}(外发走 draft-gate 审批,标已读是 UI 行为)`)
  }
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('channel_list', {})], { stopReason: 'toolUse' }),
    fauxAssistantMessage([fauxToolCall('channel_history', { channel: 'wecom' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('渠道已查看,企业微信 1 条未读'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '看看有哪些频道,读一下企业微信的消息' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  assert.equal(execEntries(dir, 'channel_list').length, 1)
  assert.equal(execEntries(dir, 'channel_history').length, 1)
  assert.ok(!execEntries(dir, 'channel_list')[0]?.isError)
  assert.equal(gw.unread('wecom'), 1, '模型读历史不推进水位线(只读)')
  await app.close()
})

await test('message-gateway:onEvent 事件链 received/sent/read 顺序发布,回调抛错不阻断', async () => {
  const dir = freshDir('gw-events')
  const events: string[] = []
  const gw = createMessageGateway({
    stateDir: dir,
    onEvent: (event) => {
      events.push(event.kind)
      if (event.kind === 'message.sent') throw new Error('回调炸了也不阻断')
    },
  })
  gw.simulateInbound('whatsapp', 'in-1', 'p1')
  gw.send('whatsapp', 'out-1', 'p1')
  gw.markRead('whatsapp')
  assert.deepEqual(events, ['message.received', 'message.sent', 'channel.read'], '事件按链路顺序发布')
  assert.equal(gw.history('whatsapp').length, 2, '回调抛错不影响收发主流程')
  // 落盘回读:事件文件存在且条数正确
  const lines = readFileSync(join(dir, 'messages.jsonl'), 'utf8').split('\n').filter((l) => l.trim().length > 0)
  assert.equal(lines.length, 2, 'messages.jsonl 落盘 2 条消息事件')
})

// ---------------------------------------------------------------------------
// 19. draft-gate M3(审批 UI 支撑):onEvent 事件流 + cli-app 装配桥接 + /api/drafts HTTP 端点
// ---------------------------------------------------------------------------

await test('draft-gate M3:onEvent 事件流 created/updated 按状态机顺序发布,回调抛错不阻断(fail open)', async () => {
  const dir = freshDir('draft-m3-events')
  const events: Array<{ time: number; kind: string; id: string; status: string }> = []
  const g = createDraftGate({
    stateDir: dir,
    onEvent: (event) => {
      events.push({ time: event.time, kind: event.kind, id: event.draft.id, status: event.draft.status })
      if (event.kind === 'draft.updated') throw new Error('回调炸了也不阻断')
    },
  })
  const d = await g.enqueue({ kind: 'crm.followup', rendered: { channel: 'email', body: 'b' }, variables: {}, source: {} })
  await g.edit(d.id, '修正正文')
  await g.approve(d.id, 'haydon')
  await g.deliver(d.id)
  const d2 = await g.enqueue({ kind: 'crm.followup', rendered: { channel: 'email', body: 'x' }, variables: {}, source: {} })
  await g.reject(d2.id, 'candy')
  assert.deepEqual(events.map((e) => e.kind), [
    'draft.created', 'draft.updated', 'draft.updated', 'draft.updated', 'draft.created', 'draft.updated',
  ], '事件按状态机链路顺序发布(enqueue/edit/approve/deliver/enqueue/reject)')
  assert.deepEqual(events.map((e) => e.status), ['pending', 'pending', 'approved', 'sent', 'pending', 'rejected'])
  for (const e of events) assert.ok(typeof e.time === 'number', 'DraftEvent.time 为毫秒时间戳')
  assert.equal(g.get(d.id)?.status, 'sent', '回调抛错不影响状态机(fail open)')
  assert.equal(g.get(d2.id)?.status, 'rejected')
  const jsonl = readFileSync(join(dir, 'drafts.jsonl'), 'utf8').split('\n').filter((l) => l.trim().length > 0)
  assert.equal(jsonl.length, 6, 'drafts.jsonl append-only 落盘 6 条事件')
})

await test('draft-gate M3:cli-app 装配 —— dataBus topic draft.gate 广播 + /api/drafts HTTP 全链路(approve→deliver→outbox)', async () => {
  const dir = freshDir('draft-m3-brandapp')
  const app = await createCliApp({ stateDir: dir, consolePort: 0 })
  try {
    assert.ok(app.draftGate, '缺省装配应暴露 draftGate')
    assert.ok(app.consolePort > 0, 'consolePort:0 应由系统分配实际端口')
    // dataBus 精确 topic 订阅:scan 入队事件应广播到 draft.gate(→ SSE 直达 renderer)
    const topics: Array<{ topic: string; kind: string }> = []
    const unsubscribe = app.capability.dataBus.subscribe('draft.gate', (m) => {
      topics.push({ topic: m.topic, kind: (m.payload as { kind: string }).kind })
    })
    app.draftGate.registerGenerator('crm.followup', () => [
      {
        kind: 'crm.followup',
        channel: 'email',
        to: 'tom@x.com',
        subject: 'Hi Tom',
        body: '你好 Tom',
        variables: {},
        source: { ruleId: 'r1' },
      },
    ])
    const [draft] = await app.draftGate.scan('crm.followup')
    assert.equal(draft.status, 'pending')
    assert.deepEqual(topics, [{ topic: 'draft.gate', kind: 'draft.created' }], '入队事件应广播到 dataBus topic draft.gate')
    unsubscribe()

    const base = `http://127.0.0.1:${app.consolePort}`
    // GET 队列(未过滤)
    const listRes = await fetch(`${base}/api/drafts`)
    assert.equal(listRes.status, 200)
    const listBody = (await listRes.json()) as { enabled: boolean; drafts: DraftItem[] }
    assert.equal(listBody.enabled, true)
    assert.equal(listBody.drafts.length, 1)
    assert.equal(listBody.drafts[0]?.id, draft.id)
    // 审批闸门:未获批准 HTTP 投递应 400
    const early = await fetch(`${base}/api/drafts/${draft.id}/deliver`, { method: 'POST' })
    assert.equal(early.status, 400, '未获批准 HTTP 投递应 400')
    // POST approve(by 透传)
    const approveRes = await fetch(`${base}/api/drafts/${draft.id}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ by: 'tester' }),
    })
    assert.equal(approveRes.status, 200)
    const approved = ((await approveRes.json()) as { draft: DraftItem }).draft
    assert.equal(approved.status, 'approved')
    assert.equal(approved.decidedBy, 'tester')
    // GET ?status= 过滤
    const pendingRes = await fetch(`${base}/api/drafts?status=pending`)
    const pendingBody = (await pendingRes.json()) as { drafts: DraftItem[] }
    assert.equal(pendingBody.drafts.length, 0, 'approve 后 pending 过滤应为空')
    // POST deliver → sent + outbox MOCK 落盘
    const deliverRes = await fetch(`${base}/api/drafts/${draft.id}/deliver`, { method: 'POST' })
    assert.equal(deliverRes.status, 200)
    const sent = ((await deliverRes.json()) as { draft: DraftItem }).draft
    assert.equal(sent.status, 'sent')
    assert.equal(readdirSync(join(dir, 'outbox')).length, 1, 'cli-app 缺省 outbox MOCK 落盘投递')
    // 不存在的草稿 → 400
    const missing = await fetch(`${base}/api/drafts/d-999/approve`, { method: 'POST' })
    assert.equal(missing.status, 400, '不存在的草稿应 400')
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------
// 配置继承(v5 吸收点 15:全局默认 → 渠道覆盖 → 一键回归)
// ---------------------------------------------------------------------------

await test('message-gateway:配置继承 —— 全局默认继承,渠道覆盖单键,合并视图正确', async () => {
  const dir = freshDir('gw-config-basic')
  const gw = createMessageGateway({
    stateDir: dir,
    agentConfig: { tone: 'natural', language: 'en', greeting: 'Hi' },
  })
  // 未覆盖渠道:合并视图 = 全局默认(agentConfig 种子)
  assert.deepEqual(gw.getChannelConfig('whatsapp'), { tone: 'natural', language: 'en', greeting: 'Hi' })
  // 渠道覆盖单键:仅覆盖键生效,其余键继续继承全局
  gw.setChannelConfig('whatsapp', { language: 'zh' })
  assert.deepEqual(gw.getChannelConfig('whatsapp'), { tone: 'natural', language: 'zh', greeting: 'Hi' })
  // 其他渠道不受覆盖影响
  assert.deepEqual(gw.getChannelConfig('wecom'), { tone: 'natural', language: 'en', greeting: 'Hi' })
  // 全局默认更新:未覆盖渠道跟随新默认,已覆盖键不受影响
  gw.setGlobalConfig({ tone: 'formal' })
  assert.deepEqual(gw.getChannelConfig('wecom'), { tone: 'formal', language: 'en', greeting: 'Hi' }, '未覆盖渠道跟随全局新默认')
  assert.deepEqual(gw.getChannelConfig('whatsapp'), { tone: 'formal', language: 'zh', greeting: 'Hi' }, '覆盖键 language 不受全局更新影响')
  // getGlobalConfig 返回全局默认视图(不含渠道覆盖)
  assert.deepEqual(gw.getGlobalConfig(), { tone: 'formal', language: 'en', greeting: 'Hi' })
})

await test('message-gateway:配置继承 —— followGeneral 一键回归,config.* 事件链,未知渠道拒绝', async () => {
  const dir = freshDir('gw-config-revert')
  const events: MessageGatewayEvent[] = []
  const gw = createMessageGateway({ stateDir: dir, onEvent: (e) => events.push(e) })
  gw.setChannelConfig('wecom', { tone: 'formal' })
  // followGeneral 一键回归:覆盖删除,合并视图回到全局默认
  gw.followGeneral('wecom')
  assert.deepEqual(gw.getChannelConfig('wecom'), {})
  // config.* 事件链:channel.updated → channel.reverted(配置事件仅经 onEvent)
  assert.deepEqual(events.map((e) => e.kind), ['config.channel.updated', 'config.channel.reverted'])
  assert.ok(!existsSync(join(dir, 'messages.jsonl')), '配置事件不进消息流落盘(messages.jsonl 不存在)')
  // 未知渠道拒绝(三方法同防)
  assert.throws(() => gw.setChannelConfig('telegram', { tone: 'x' }), /未知渠道/)
  assert.throws(() => gw.getChannelConfig('telegram'), /未知渠道/)
  assert.throws(() => gw.followGeneral('telegram'), /未知渠道/)
})

await test('message-gateway:配置继承 —— 持久化重启回读,全局/覆盖均恢复', async () => {
  const dir = freshDir('gw-config-restart')
  const gw1 = createMessageGateway({
    stateDir: dir,
    agentConfig: { tone: 'natural', language: 'en' },
  })
  gw1.setGlobalConfig({ language: 'zh' })
  gw1.setChannelConfig('whatsapp', { tone: 'formal' })
  // 重启回读:持久化优先于种子默认
  const gw2 = createMessageGateway({
    stateDir: dir,
    agentConfig: { tone: 'natural', language: 'en' },
  })
  assert.deepEqual(gw2.getGlobalConfig(), { tone: 'natural', language: 'zh' }, '全局默认从持久化恢复(种子默认被持久化值覆盖)')
  assert.deepEqual(gw2.getChannelConfig('whatsapp'), { tone: 'formal', language: 'zh' }, '渠道覆盖恢复,未覆盖键继承全局')
  // followGeneral 后落盘 channels 为空(一键回归持久化)
  gw2.followGeneral('whatsapp')
  const raw = JSON.parse(readFileSync(join(dir, 'channel-config.json'), 'utf8')) as { global: Record<string, string>; channels: Record<string, Record<string, string>> }
  assert.deepEqual(raw.channels, {}, '回归后渠道覆盖清空')
})

// ---------------------------------------------------------------------------
// 人机协作升级(v5 吸收点 16:Escalation 双触发不中断 + 双向通知)
// ---------------------------------------------------------------------------

await test('escalation:trigger 创建 open 记录并发布事件;双触发各自独立成条', async () => {
  const dir = freshDir('esc-basic')
  const events: EscalationEvent[] = []
  const esc = createEscalation({ stateDir: dir, onEvent: (e) => events.push(e) })
  // 双触发(v5:客户要求人工 / 超出知识库):各自独立成条,互不合并
  const a = esc.trigger({ trigger: 'human-requested', channel: 'whatsapp', peer: '+8613800001234', note: '客户要求人工客服' })
  const b = esc.trigger({ trigger: 'out-of-knowledge-base', channel: 'whatsapp', peer: '+8613800001234', note: '问题超出知识库' })
  assert.equal(a.id, 'esc-1')
  assert.equal(b.id, 'esc-2')
  assert.equal(a.status, 'open')
  assert.equal(b.status, 'open')
  assert.deepEqual(events.map((e) => e.kind), ['escalation.triggered', 'escalation.triggered'], '双触发各自发布 triggered 事件')
  assert.deepEqual(events.map((e) => e.item.trigger), ['human-requested', 'out-of-knowledge-base'], '事件携带触发标识(团队通知桥接位)')
  assert.equal(esc.list({ status: 'open' }).length, 2)
  const jsonl = readFileSync(join(dir, 'escalations.jsonl'), 'utf8').split('\n').filter((l) => l.trim().length > 0)
  assert.equal(jsonl.length, 2, 'escalations.jsonl append-only 落盘 2 条事件')
})

await test('escalation:resolve 人工决策 open→resolved;终态不可再动;回调抛错不阻断', async () => {
  const dir = freshDir('esc-resolve')
  const events: EscalationEvent[] = []
  const esc = createEscalation({
    stateDir: dir,
    onEvent: (e) => {
      events.push(e)
      throw new Error('团队通知桥接失败')
    },
  })
  const item = esc.trigger({ trigger: 'human-requested' })
  const resolved = esc.resolve(item.id, 'haydon')
  assert.equal(resolved.status, 'resolved')
  assert.equal(resolved.resolvedBy, 'haydon')
  assert.ok(typeof resolved.resolvedAt === 'number')
  assert.equal(esc.get(item.id)?.status, 'resolved', '回调抛错不影响状态机(fail open)')
  // 终态不可再动:resolved 再 resolve 抛错
  assert.throws(() => esc.resolve(item.id, 'haydon'), /仅 open 可解决/)
  // 不存在的记录抛错
  assert.throws(() => esc.resolve('esc-999', 'haydon'), /升级记录不存在/)
  // 事件链:triggered → resolved(顺序发布)
  assert.deepEqual(events.map((e) => e.kind), ['escalation.triggered', 'escalation.resolved'])
})

await test('escalation:模型工具 escalate 经模型调用可用(不中断语义);resolve 非模型工具(人工红线)', async () => {
  const dir = freshDir('esc-tools')
  const esc = createEscalation({ stateDir: dir })
  const app = await createDurableApp({ stateDir: dir, extensions: [createApprovalAudit({ stateDir: dir }).extension, esc.extension] })
  try {
    assert.ok(app.faux)
    // 工具注册红线:escalate 在册;resolve 类操作不在册(人工决策红线)
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    assert.ok(names.includes('escalate'), 'registry 应含 escalate')
    assert.ok(!names.includes('escalation_resolve') && !names.includes('escalation_list'), 'resolve/list 不应注册为模型工具(人工红线)')
    // faux 模型编排调用 escalate:执行返回确认文本后 AI 继续服务(不中断语义)
    app.faux.setResponses([
      fauxAssistantMessage([fauxToolCall('escalate', { trigger: 'human-requested', note: '客户要求人工', channel: 'whatsapp' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage('好的,我已通知团队为您安排专家,请问还有什么可以帮您?'),
    ])
    const sub = await app.root.submit({ type: 'input', content: '我要找人工客服' }, ctx)
    const settled = await sub.wait(ctx)
    assert.equal(settled.status, 'done', 'escalate 触发后对话不中断,正常完成')
    const execs = execEntries(dir, 'escalate')
    assert.equal(execs.length, 1, 'escalate 应有 1 条 execution 审计留痕')
    assert.equal(esc.list().length, 1, '升级记录已入册')
    assert.equal(esc.list()[0]?.trigger, 'human-requested')
  } finally {
    await app.close()
  }
})

await test('escalation:重启回读 —— open/resolved 状态与序号均恢复', async () => {
  const dir = freshDir('esc-restart')
  const esc1 = createEscalation({ stateDir: dir })
  esc1.trigger({ trigger: 'human-requested' })
  const toResolve = esc1.trigger({ trigger: 'out-of-knowledge-base' })
  esc1.resolve(toResolve.id, 'haydon')
  // 重启回读:状态与序号均恢复
  const esc2 = createEscalation({ stateDir: dir })
  assert.equal(esc2.list().length, 2)
  assert.equal(esc2.get('esc-1')?.status, 'open')
  assert.equal(esc2.get('esc-2')?.status, 'resolved')
  assert.equal(esc2.get('esc-2')?.resolvedBy, 'haydon')
  // 序号恢复:新触发编号续接(不覆盖既有记录)
  const next = esc2.trigger({ trigger: 'human-requested' })
  assert.equal(next.id, 'esc-3')
})

await test('escalation:cli-app 装配 —— dataBus topic escalation 广播(v5 吸收点 16)', async () => {
  const dir = freshDir('esc-brandapp')
  const app = await createCliApp({ stateDir: dir, consolePort: 0 })
  try {
    assert.ok(app.escalation, '恒装配应暴露 escalation')
    // dataBus 精确 topic 订阅:trigger/resolve 事件应广播到 escalation(→ SSE 直达 renderer)
    const topics: Array<{ topic: string; kind: string }> = []
    const unsubscribe = app.capability.dataBus.subscribe('escalation', (m) => {
      topics.push({ topic: m.topic, kind: (m.payload as { kind: string }).kind })
    })
    const item = app.escalation.trigger({ trigger: 'human-requested', channel: 'whatsapp', note: '客户要求人工' })
    app.escalation.resolve(item.id, 'haydon')
    assert.deepEqual(topics, [
      { topic: 'escalation', kind: 'escalation.triggered' },
      { topic: 'escalation', kind: 'escalation.resolved' },
    ], '升级事件应广播到 dataBus topic escalation(团队通知双向桥接位)')
    unsubscribe()
    // 模型工具在册
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    assert.ok(names.includes('escalate'), 'cli-app registry 应含 escalate')
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------
// 任务拆解 / 清单 / 目标(P1:对齐 OpenWorker todo_write 三态清单模型)
// ---------------------------------------------------------------------------

await test('progress-list:三态清单写入 + 目标 + progress.jsonl 事件流', async () => {
  const dir = freshDir('progress-basic')
  const events: ProgressEvent[] = []
  const list = createProgressList({ stateDir: dir, onEvent: (e) => events.push(e) })
  const snapshot = list.write({
    goal: '完成 Target 上新',
    todos: [
      { content: '拉取竞品价格', status: 'done' },
      { content: '生成标题矩阵', status: 'in_progress' },
      { content: '提交待审草稿' },
    ],
  })
  assert.equal(snapshot.goal, '完成 Target 上新')
  assert.deepEqual(
    snapshot.todos.map((t) => [t.id, t.content, t.status]),
    [[1, '拉取竞品价格', 'done'], [2, '生成标题矩阵', 'in_progress'], [3, '提交待审草稿', 'pending']],
    '序号 1 起重编,缺省状态 pending',
  )
  assert.deepEqual(list.read(), snapshot, 'read 返回当前快照')
  assert.deepEqual(events.map((e) => e.kind), ['progress.written'], '每次写入发布一条 progress.written')
  assert.equal(events[0]?.snapshot.goal, '完成 Target 上新', '事件携带完整快照(Progress 面板渲染源)')
  const jsonl = readFileSync(join(dir, 'progress.jsonl'), 'utf8').split('\n').filter((l) => l.trim().length > 0)
  assert.equal(jsonl.length, 1, 'progress.jsonl append-only 落盘 1 条')
})

await test('progress-list:校验红线 —— 空内容/非法状态/多于一个 in_progress 抛错', async () => {
  const dir = freshDir('progress-guard')
  const list = createProgressList({ stateDir: dir })
  assert.throws(() => list.write({ todos: [{ content: '   ' }] }), /待办第 1 条缺少内容/, '空内容抛错')
  assert.throws(() => list.write({ todos: [{ content: 'ok', status: 'doing' as never }] }), /状态非法/, '非法状态抛错')
  assert.throws(
    () => list.write({ todos: [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'in_progress' }] }),
    /最多一个 in_progress/,
    '多于一个 in_progress 抛错(对齐 OpenWorker Progress 面板语义)',
  )
  assert.equal(list.read().todos.length, 0, '校验失败不落地(内存态保持空)')
  const ok = list.write({ todos: [{ content: 'a', status: 'in_progress' }, { content: 'b' }] })
  assert.equal(ok.todos.length, 2, '单 in_progress 合法')
  assert.equal(list.read().goal, undefined, '空 goal 等同未声明(不写入字段)')
})

await test('progress-list:重启回读 —— 取末条快照,半行跳过,clear 清空但事件流保留', async () => {
  const dir = freshDir('progress-restart')
  const list1 = createProgressList({ stateDir: dir })
  list1.write({ goal: '第一轮', todos: [{ content: '一步' }] })
  list1.write({
    goal: '第二轮',
    todos: [{ content: '一步', status: 'done' }, { content: '两步', status: 'in_progress' }],
  })
  // 半行(并发写入残留)追加:重启回读应跳过不阻断
  appendFileSync(join(dir, 'progress.jsonl'), '{"time":1,"kind":"progress.written","snap\n', 'utf8')
  const list2 = createProgressList({ stateDir: dir })
  assert.equal(list2.read().goal, '第二轮', '取末条有效快照(全量重写语义)')
  assert.deepEqual(list2.read().todos.map((t) => t.status), ['done', 'in_progress'], '半行跳过不阻断启动')
  const cleared = list2.clear()
  assert.deepEqual(cleared.todos, [], 'clear 清空空清单')
  assert.equal(cleared.goal, undefined, 'clear 同时清目标')
  const lines = readFileSync(join(dir, 'progress.jsonl'), 'utf8').split('\n').filter((l) => l.trim().length > 0)
  assert.equal(lines.length, 4, '事件流保留历史(2 写 + 1 半行 + 1 clear)')
  const list3 = createProgressList({ stateDir: dir })
  assert.deepEqual(list3.read().todos, [], '清空后重启仍为空清单')
})

await test('progress-list:模型工具 todo_write/todo_list 在册,faux 编排调用落地清单', async () => {
  const dir = freshDir('progress-tools')
  const list = createProgressList({ stateDir: dir })
  const app = await createDurableApp({
    stateDir: dir,
    extensions: [createApprovalAudit({ stateDir: dir }).extension, list.extension],
  })
  try {
    assert.ok(app.faux)
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    assert.ok(names.includes('todo_write') && names.includes('todo_list'), 'registry 应含 todo_write/todo_list')
    app.faux.setResponses([
      fauxAssistantMessage(
        [
          fauxToolCall('todo_write', {
            goal: '拆解任务',
            todos: [{ content: '第一步' }, { content: '第二步', status: 'in_progress' }],
          }),
        ],
        { stopReason: 'toolUse' },
      ),
      fauxAssistantMessage('已按清单推进'),
    ])
    const sub = await app.root.submit({ type: 'input', content: '开始' }, ctx)
    const settled = await sub.wait(ctx)
    assert.equal(settled.status, 'done', 'todo_write 后对话不中断')
    assert.equal(list.read().goal, '拆解任务', 'todo_write 经模型调用落地目标')
    assert.deepEqual(list.read().todos.map((t) => t.status), ['pending', 'in_progress'], '三态清单落地')
    assert.equal(execEntries(dir, 'todo_write').length, 1, 'todo_write 应有 1 条 execution 审计留痕')
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------
// 请求闸门 + 无人值守(P2:抑制 ask_user 打断,对齐 OpenWorker unattended.json)
// ---------------------------------------------------------------------------

await test('request-broker:普通会话入队 pending,人工 resolve,终态不可再动', async () => {
  const dir = freshDir('request-basic')
  const events: RequestBrokerEvent[] = []
  const broker = createRequestBroker({ stateDir: dir, onEvent: (e) => events.push(e) })
  const item = broker.request({ kind: 'question', prompt: ' 需要确认配色方案吗? ' })
  assert.equal(item.id, 'r-1')
  assert.equal(item.sessionId, 'default', '省略会话 = default')
  assert.equal(item.status, 'pending', '普通会话入队待人工回应')
  assert.equal(item.prompt, '需要确认配色方案吗?', 'prompt 去空白')
  assert.equal(item.resolvedAt, undefined, 'pending 未决议')
  assert.throws(() => broker.request({ kind: 'question', prompt: '  ' }), /请求内容不能为空/, '空 prompt 抛错')
  assert.throws(() => broker.request({ kind: 'chat' as never, prompt: 'x' }), /请求类型非法/, '非法请求类型抛错')
  const approved = broker.resolve(item.id, 'approved', 'haydon')
  assert.equal(approved.status, 'approved')
  assert.equal(approved.resolvedBy, 'haydon')
  assert.ok(typeof approved.resolvedAt === 'number')
  assert.throws(() => broker.resolve(item.id, 'denied', 'haydon'), /仅 pending 可决议/, '终态不可再动')
  assert.throws(() => broker.resolve('r-999', 'approved', 'haydon'), /请求不存在/, '不存在抛错')
  assert.equal(broker.list({ status: 'approved' }).length, 1)
  assert.deepEqual(events.map((e) => e.kind), ['request.created', 'request.resolved'], '事件链顺序发布')
})

await test('request-broker:无人值守会话 auto 降级不阻塞 + unattended.json 落盘/回读', async () => {
  const dir = freshDir('request-unattended')
  const events: RequestBrokerEvent[] = []
  const broker = createRequestBroker({ stateDir: dir, onEvent: (e) => events.push(e) })
  broker.setUnattended('a14751c4-c4', true)
  assert.equal(broker.unattended('a14751c4-c4'), true)
  assert.deepEqual(broker.unattendedSessions(), ['a14751c4-c4'])
  // 落盘格式对齐 OpenWorker({"<sessionId>":true},缩进 2)
  const raw = readFileSync(join(dir, 'unattended.json'), 'utf8')
  assert.deepEqual(JSON.parse(raw), { 'a14751c4-c4': true }, 'unattended.json 结构对齐 OpenWorker')
  assert.ok(raw.includes('\n  "a14751c4-c4": true'), '缩进 JSON(宿主可直接比对)')
  // 无人值守会话:request 立即降级 auto(不阻塞、不等人工)
  const item = broker.request({ sessionId: 'a14751c4-c4', kind: 'plan', prompt: '是否继续压缩图片?' })
  assert.equal(item.status, 'auto', '无人值守会话自动降级')
  assert.ok(typeof item.resolvedAt === 'number', 'auto 立即写 resolvedAt(不阻塞语义)')
  assert.ok(item.autoReason?.includes('无人值守'), 'auto 记录降级原因')
  assert.equal(broker.list({ status: 'pending' }).length, 0, '不产生 pending(不打断用户)')
  // 重启回读:开关与请求队列均恢复
  const broker2 = createRequestBroker({ stateDir: dir })
  assert.equal(broker2.unattended('a14751c4-c4'), true, '开关从 unattended.json 回读')
  assert.equal(broker2.get('r-1')?.status, 'auto', '请求经 requests.jsonl 回读')
  assert.equal(broker2.request({ sessionId: 'a14751c4-c4', kind: 'directory', prompt: '允许读取 D:/x?' }).status, 'auto', '重启后仍不打断')
  // 关闭开关:落盘仅保留 true 项;重启后普通会话回到 pending
  broker2.setUnattended('a14751c4-c4', false)
  assert.equal(broker2.unattended('a14751c4-c4'), false)
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'unattended.json'), 'utf8')), {}, '关闭后落盘仅写 true 项')
  const broker3 = createRequestBroker({ stateDir: dir })
  assert.equal(broker3.request({ sessionId: 'a14751c4-c4', kind: 'question', prompt: '继续吗?' }).status, 'pending', '关开关后恢复入队待人工')
  // 坏开关文件按全关启动(安全优先)
  writeFileSync(join(dir, 'unattended.json'), '{oops', 'utf8')
  const broker4 = createRequestBroker({ stateDir: dir })
  assert.equal(broker4.unattended('a14751c4-c4'), false, '坏开关文件按全关启动(安全优先)')
})

await test('progress/request:cli-app 装配 —— dataBus 双 topic 广播 + /api HTTP 全链路', async () => {
  const dir = freshDir('progress-request-brandapp')
  const app = await createCliApp({ stateDir: dir, consolePort: 0 })
  try {
    assert.ok(app.progressList, '恒装配应暴露 progressList')
    assert.ok(app.requestBroker, '恒装配应暴露 requestBroker')
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    assert.ok(names.includes('todo_write') && names.includes('todo_list'), 'cli-app registry 应含 todo_write/todo_list')
    assert.ok(names.includes('request_ask') && names.includes('request_list'), 'cli-app registry 应含 request_ask/request_list')
    // dataBus 精确 topic 订阅(→ SSE 直达 renderer)
    const progressTopics: string[] = []
    const requestTopics: string[] = []
    const unsubA = app.capability.dataBus.subscribe('progress.list', (m) => {
      progressTopics.push((m.payload as { kind: string }).kind)
    })
    const unsubB = app.capability.dataBus.subscribe('request.broker', (m) => {
      requestTopics.push((m.payload as { kind: string }).kind)
    })
    app.progressList.write({ goal: '对齐 OpenWorker', todos: [{ content: '落码' }, { content: '测试', status: 'in_progress' }] })
    app.requestBroker.request({ kind: 'question', prompt: '继续吗?' })
    app.requestBroker.setUnattended('s-1', true)
    assert.deepEqual(progressTopics, ['progress.written'], 'progress 事件应广播到 topic progress.list')
    assert.deepEqual(requestTopics, ['request.created', 'request.unattended'], '请求事件应广播到 topic request.broker')
    unsubA()
    unsubB()

    const base = `http://127.0.0.1:${app.consolePort}`
    // GET /api/progress(Progress 面板同源投影)
    const pRes = await fetch(`${base}/api/progress`)
    assert.equal(pRes.status, 200)
    const pBody = (await pRes.json()) as { enabled: boolean; goal?: string; todos: Array<{ status: string }> }
    assert.equal(pBody.enabled, true)
    assert.equal(pBody.goal, '对齐 OpenWorker')
    assert.deepEqual(pBody.todos.map((t) => t.status), ['pending', 'in_progress'])
    // GET /api/requests(过滤 + 无人值守清单)
    const rRes = await fetch(`${base}/api/requests?status=pending`)
    assert.equal(rRes.status, 200)
    const rBody = (await rRes.json()) as { enabled: boolean; requests: Array<{ id: string }>; unattended: string[] }
    assert.equal(rBody.enabled, true)
    assert.equal(rBody.requests.length, 1, 'status=pending 过滤')
    assert.deepEqual(rBody.unattended, ['s-1'], '已开启无人值守的会话清单投影')
    // PUT /api/requests/unattended(宿主/UI 开关;AI 无此工具)
    const putRes = await fetch(`${base}/api/requests/unattended`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 's-2', value: true }),
    })
    assert.equal(putRes.status, 200)
    const putBody = (await putRes.json()) as { sessionId: string; unattended: boolean }
    assert.deepEqual(putBody, { sessionId: 's-2', unattended: true })
    assert.equal(
      app.requestBroker.request({ sessionId: 's-2', kind: 'plan', prompt: '继续?' }).status,
      'auto',
      'HTTP 开关写入即生效(无人值守立即不阻塞)',
    )
  } finally {
    await app.close()
  }
})

await test('progress/request:未装配诚实降级 —— progressList:false 投影 enabled:false,写端点 501', async () => {
  const dir = freshDir('progress-request-off')
  const app = await createCliApp({ stateDir: dir, consolePort: 0, progressList: false, requestBroker: false })
  try {
    assert.equal(app.progressList, undefined, 'progressList:false 不装配')
    assert.equal(app.requestBroker, undefined, 'requestBroker:false 不装配')
    const base = `http://127.0.0.1:${app.consolePort}`
    const p = (await (await fetch(`${base}/api/progress`)).json()) as { enabled: boolean; todos: unknown[] }
    assert.deepEqual(p, { enabled: false, todos: [] }, '未装配 /api/progress 诚实降级')
    const r = (await (await fetch(`${base}/api/requests`)).json()) as { enabled: boolean; requests: unknown[]; unattended: unknown[] }
    assert.deepEqual(r, { enabled: false, requests: [], unattended: [] }, '未装配 /api/requests 诚实降级')
    const put = await fetch(`${base}/api/requests/unattended`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 'x', value: true }),
    })
    assert.equal(put.status, 501, '未装配写端点 501')
  } finally {
    await app.close()
  }
})

// ---------------------------------------------------------------------------
// 会话级沙箱授权分级(P3:对齐 OpenWorker coworker.roots 一族)
// ---------------------------------------------------------------------------

await test('session-roots:workspace 隐式根 + extra 授权分级 + 最长前缀命中 + 越界判别', async () => {
  const dir = freshDir('roots-basic')
  const events: SessionRootEvent[] = []
  const roots = createSessionRoots({ stateDir: dir, onEvent: (e) => events.push(e) })
  // workspace 隐式根:每会话一个,缺省 <stateDir>/workspace/<sessionId>,归一化 + 缺省 rw
  const shown = roots.list('s-1')
  assert.equal(shown.length, 1, 'workspace 隐式根置首')
  assert.equal(shown[0]!.origin, 'workspace')
  assert.equal(shown[0]!.access, 'write', 'workspace 缺省读写')
  const wsPath = `${dir.replaceAll('\\', '/')}/workspace/s-1`
  assert.equal(shown[0]!.path, wsPath, 'workspace 落点缺省 stateDir/workspace/<sessionId>')
  assert.equal(roots.workspaceAccess('s-1'), 'write')
  // extra 授权:路径归一化(反斜杠→正斜杠、去尾斜杠)+ 只读命中
  const media = roots.grant('s-1', 'D:\\Shared\\Media\\', 'read', 'host')
  assert.equal(media.path, 'D:/Shared/Media', '路径归一化')
  assert.equal(media.origin, 'extra')
  assert.equal(roots.list('s-1').length, 2, 'workspace 置首 + extra 追加')
  assert.equal(roots.check('s-1', 'D:/Shared/Media/a.png')?.access, 'read', '只读 extra 根命中')
  // 同路径重复授权幂等更新级别(不新增根)
  roots.grant('s-1', 'D:/Shared/Media', 'write', 'host')
  assert.equal(roots.list('s-1').length, 2, '重复授权幂等')
  assert.equal(roots.check('s-1', 'D:/Shared/Media/a.png')?.access, 'write', '幂等更新访问级别')
  // 最长前缀:更具体的根覆盖更宽的根(对齐 coworker.overrides)
  const narrow = roots.grant('s-1', `${wsPath}/readonly`, 'read', 'host')
  assert.equal(roots.check('s-1', `${wsPath}/readonly/x.txt`)?.root.path, narrow.path, '更具体根优先命中')
  assert.equal(roots.check('s-1', `${wsPath}/readonly/x.txt`)?.access, 'read')
  assert.equal(roots.check('s-1', `${wsPath}/other.txt`)?.root.origin, 'workspace', '更宽根仍生效')
  assert.equal(roots.check('s-1', `${wsPath}/other.txt`)?.access, 'write')
  // 越界:不在任何根内 / 空路径 / 同前缀但非父子目录
  assert.equal(roots.check('s-1', 'C:/Windows/System32'), null, '越界返回 null')
  assert.equal(roots.check('s-1', '   '), null, '空路径视为越界')
  assert.equal(roots.check('s-1', `${wsPath}-evil/x`), null, '目录边界判定(同前缀非同根)')
  // workspace 整根只读(对齐 coworker.readonly 语义)
  const downgraded = roots.setWorkspaceAccess('s-1', 'read', 'host')
  assert.equal(downgraded.access, 'read')
  assert.equal(roots.workspaceAccess('s-1'), 'read')
  assert.equal(roots.check('s-1', `${wsPath}/other.txt`)?.access, 'read', '降级后 workspace 命中只读')
  // 撤销:extra 可撤、workspace 不可撤、未授权返回 false
  assert.equal(roots.revoke('s-1', 'D:/Shared/Media', 'host'), true, '撤销命中')
  assert.equal(roots.list('s-1').length, 2, '撤销后剩 workspace + narrow')
  assert.equal(roots.revoke('s-1', 'D:/NotThere', 'host'), false, '撤销未授权根返回 false')
  assert.equal(roots.revoke('s-1', wsPath, 'host'), false, 'workspace 根不可撤')
  // 校验红线 + 事件链
  assert.throws(() => roots.grant('s-1', '   ', 'read', 'host'), /不能为空/, '空路径抛错')
  assert.throws(() => roots.grant('s-1', 'D:/x', 'rw' as never, 'host'), /访问级别非法/, '非法级别抛错')
  assert.deepEqual(
    events.map((e) => e.kind),
    ['root.granted', 'root.granted', 'root.granted', 'root.workspace_access', 'root.revoked'],
    '事件链按操作顺序发布(幂等授权亦留痕)',
  )
  const lines = readFileSync(join(dir, 'roots.jsonl'), 'utf8').split('\n').filter((l) => l.trim().length > 0)
  assert.equal(lines.length, 5, 'roots.jsonl append-only 落盘 5 条')
})

await test('session-roots:roots.jsonl 重启回读 + 半行跳过 + 模型工具只读面', async () => {
  const dir = freshDir('roots-restart')
  const r1 = createSessionRoots({ stateDir: dir })
  r1.grant('s-1', 'D:/A', 'read', 'host')
  r1.grant('s-1', 'D:/B', 'write', 'host')
  r1.setWorkspaceAccess('s-1', 'read', 'host')
  r1.revoke('s-1', 'D:/B', 'host')
  // 半行(并发写入残留)追加:重启回读应跳过不阻断
  appendFileSync(join(dir, 'roots.jsonl'), '{"time":1,"kind":"root.granted","sessionId":"s-1","ro\n', 'utf8')
  const r2 = createSessionRoots({ stateDir: dir })
  const wsPath = `${dir.replaceAll('\\', '/')}/workspace/s-1`
  assert.deepEqual(
    r2.list('s-1').map((x) => [x.origin, x.path, x.access]),
    [['workspace', wsPath, 'read'], ['extra', 'D:/A', 'read']],
    '重启回读:extra 集合 + workspace 级别恢复,半行跳过',
  )
  assert.equal(r2.workspaceAccess('s-1'), 'read', 'workspace 级别经事件回读')
  assert.equal(r2.revoke('s-1', 'D:/B', 'host'), false, '已撤销根回读后不在集合内')
  // 模型工具仅只读两个;扩权写不作模型工具(AI 不得自行扩权)
  const app = await createDurableApp({ stateDir: dir, extensions: [r2.extension] })
  try {
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    assert.ok(names.includes('roots_list') && names.includes('roots_check'), 'roots_list/roots_check 在册')
    assert.ok(!names.some((n) => /root.*(grant|revoke|access)/i.test(n)), '无扩权写工具(扩权仅宿主/UI)')
  } finally {
    await app.close()
  }
})

await test('session-roots:cli-app 装配 —— dataBus topic 广播 + /api/sessions/:id/roots + 未装配降级', async () => {
  const dir = freshDir('roots-brandapp')
  const app = await createCliApp({ stateDir: dir, consolePort: 0 })
  try {
    assert.ok(app.sessionRoots, '恒装配应暴露 sessionRoots')
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    assert.ok(names.includes('roots_list') && names.includes('roots_check'), 'cli-app registry 应含 roots_list/roots_check')
    // dataBus 精确 topic 订阅(→ SSE 直达 renderer)
    const topics: string[] = []
    const unsub = app.capability.dataBus.subscribe('session.roots', (m) => {
      topics.push((m.payload as { kind: string }).kind)
    })
    app.sessionRoots.grant('s-1', 'D:/Shared', 'read', 'host')
    app.sessionRoots.setWorkspaceAccess('s-1', 'read', 'host')
    assert.deepEqual(topics, ['root.granted', 'root.workspace_access'], '沙箱授权事件应广播到 topic session.roots')
    unsub()
    const base = `http://127.0.0.1:${app.consolePort}`
    const res = await fetch(`${base}/api/sessions/s-1/roots`)
    assert.equal(res.status, 200)
    const body = (await res.json()) as {
      enabled: boolean
      sessionId: string
      workspaceAccess: string
      roots: Array<{ origin: string; path: string; access: string }>
    }
    assert.equal(body.enabled, true)
    assert.equal(body.sessionId, 's-1')
    assert.equal(body.workspaceAccess, 'read')
    assert.deepEqual(
      body.roots.map((r) => [r.origin, r.path, r.access]),
      [['workspace', `${dir.replaceAll('\\', '/')}/workspace/s-1`, 'read'], ['extra', 'D:/Shared', 'read']],
      '端点投影 workspace + extra 根集与级别',
    )
  } finally {
    await app.close()
  }

  // 未装配:sessionRoots:false → 字段缺省 + 端点诚实降级
  const dir2 = freshDir('roots-off')
  const app2 = await createCliApp({ stateDir: dir2, consolePort: 0, sessionRoots: false })
  try {
    assert.equal(app2.sessionRoots, undefined, 'sessionRoots:false 不装配')
    const base = `http://127.0.0.1:${app2.consolePort}`
    const b = (await (await fetch(`${base}/api/sessions/s-1/roots`)).json()) as {
      enabled: boolean
      sessionId: string
      workspaceAccess: string
      roots: unknown[]
    }
    assert.deepEqual(b, { enabled: false, sessionId: 's-1', workspaceAccess: 'write', roots: [] }, '未装配端点诚实降级')
  } finally {
    await app2.close()
  }
})

// ---------------------------------------------------------------------------
// 协作工作板(P4:对齐 OpenWorker coworker.teams / selfwake)
// ---------------------------------------------------------------------------

await test('collab-board:board 状态机 propose→approve→claim→submit→verify + 两条同向红线', async () => {
  const dir = freshDir('collab-basic')
  const events: CollabEvent[] = []
  const board = createCollabBoard({ stateDir: dir, onEvent: (e) => events.push(e) })
  // propose 只落 proposed(红线①:approval creates the items)
  const proposed = board.propose('proj', [{ title: 'A' }, { title: 'B', detail: '细节' }], 'agent')
  assert.deepEqual(
    proposed.map((i) => [i.id, i.state]),
    [['b-1', 'proposed'], ['b-2', 'proposed']],
    'propose 只落 proposed,不直接建可认领项',
  )
  assert.equal(proposed[1]!.detail, '细节', 'detail 落地')
  assert.throws(() => board.claim('b-1', 'agent'), /仅 open 可认领/, '红线①:proposed 不可认领')
  assert.throws(() => board.propose('', [{ title: 'x' }], 'agent'), /board 标识不能为空/, '空 boardId 抛错')
  assert.throws(() => board.propose('proj', [], 'agent'), /提议内容不能为空/, '空 items 抛错')
  assert.throws(() => board.propose('proj', [{ title: '  ' }], 'agent'), /缺少标题/, '空标题抛错')
  // 宿主核准 → open
  const approved = board.approveProposals('proj', [], 'host')
  assert.deepEqual(approved.map((i) => i.state), ['open', 'open'], '核准(ids 空 = 批量)转 open')
  assert.throws(() => board.approveProposals('proj', ['b-1'], 'host'), /仅 proposed 可核准/, '已 open 不可重复核准')
  // 指派受理人:对他人保留认领权
  board.assign('b-2', 'lead-1', 'host')
  // lead-only 策略:worker 不可认领
  board.setClaimPolicy('proj', 'lead-only', 'host')
  assert.throws(() => board.claim('b-1', 'worker-1'), /lead-only/, 'set the claim policy to lead-only')
  const claimed = board.claim('b-1', 'lead-1', 'lead')
  assert.equal(claimed.state, 'claimed')
  assert.equal(claimed.claimedBy, 'lead-1', '认领人落地(自评红线判定源)')
  // submit 只到 review(AI 绝不落 done)
  assert.equal(board.submit('b-1', 'lead-1').state, 'review', 'submit 绝不落 done')
  assert.throws(() => board.claim('b-1', 'lead-1', 'lead'), /仅 open 可认领/, 'review 不可再认领')
  // 红线②:自评即拒
  assert.throws(() => board.verifyItem('b-1', 'done', 'lead-1'), /不得自评完成/, 'You NEVER mark your own work done')
  const done = board.verifyItem('b-1', 'done', 'host')
  assert.equal(done.state, 'done')
  assert.equal(done.verifiedBy, 'host', '复核落定人 = 宿主')
  assert.throws(() => board.verifyItem('b-1', 'done', 'host'), /仅 review 可复核/, '终态不可再复核')
  assert.throws(() => board.drop('b-1', 'host'), /已归档项不可丢弃/, 'done 为终态不可丢弃')
  // b-2 走否决回退:指派挡认领 → lead 认领 → 交复核 → 宿主否决回 claimed
  // 指派红线须绕开策略闸门:role=lead 过 lead-only,再由 assignee 判定挡住他人认领
  assert.throws(() => board.claim('b-2', 'worker-1', 'lead'), /已指派给 lead-1/, 'To hold an item back from claiming')
  assert.equal(board.claim('b-2', 'lead-1', 'lead').state, 'claimed')
  assert.equal(board.submit('b-2', 'lead-1').state, 'review')
  const rejected = board.verifyItem('b-2', 'reject', 'host', '重做')
  assert.equal(rejected.state, 'claimed', '否决回退 claimed')
  assert.equal(rejected.reviewNote, '重做', '否决说明落地')
  // digest 同源
  const dg = board.digest('proj')
  assert.equal(dg.claimPolicy, 'lead-only')
  assert.deepEqual(dg.counts, { proposed: 0, open: 0, claimed: 1, review: 0, done: 1, dropped: 0 }, 'digest 六态计数')
  assert.deepEqual(dg.open, ['b-2·claimed·B'], '未完结项摘要(截断标题)')
  // 事件链 + 落盘
  assert.deepEqual(
    events.map((e) => e.kind),
    [
      'board.item.proposed', 'board.item.proposed',
      'board.item.approved', 'board.item.approved',
      'board.item.assigned', 'board.policy',
      'board.item.claimed', 'board.item.submitted', 'board.item.verified',
      'board.item.claimed', 'board.item.submitted', 'board.item.verified',
    ],
    '事件链按状态机顺序发布',
  )
  const lines = readFileSync(join(dir, 'collab.jsonl'), 'utf8').split('\n').filter((l) => l.trim().length > 0)
  assert.equal(lines.length, 12, 'collab.jsonl append-only 落盘 12 条')
})

await test('collab-board:journal 持久化 + collab.jsonl 重启回读 + 半行跳过 + 模型工具只读面', async () => {
  const dir = freshDir('collab-restart')
  const b1 = createCollabBoard({ stateDir: dir })
  b1.propose('proj', [{ title: 'A' }, { title: 'B' }], 'agent')
  b1.approveProposals('proj', [], 'host')
  b1.claim('b-1', 'worker-1')
  b1.submit('b-1', 'worker-1')
  b1.setClaimPolicy('proj', 'lead-only', 'host')
  // journal:kind 三态 + refs(file:line 引用)
  const j1 = b1.journalAppend('proj', 'finding', '发现 X', ['a.ts:12', 'entity-A'], 'agent')
  assert.equal(j1.id, 'j-1')
  assert.deepEqual(j1.refs, ['a.ts:12', 'entity-A'], 'refs 落地')
  b1.journalAppend('proj', 'decision', '决策 Y', [], 'agent')
  assert.equal(b1.journal('proj').length, 2, '追加序读取')
  assert.equal(b1.journal('proj', { kind: 'decision' }).length, 1, 'kind 过滤')
  assert.throws(() => b1.journalAppend('proj', 'note' as never, 'x', [], 'agent'), /日志类型非法/, '非法 kind 抛错')
  assert.throws(() => b1.journalAppend('proj', 'finding', '  ', [], 'agent'), /正文不能为空/, '空正文抛错')
  // 半行(并发写入残留)追加:重启回读应跳过不阻断
  appendFileSync(join(dir, 'collab.jsonl'), '{"time":1,"kind":"journal.appended","entry":{"id":"j-9"\n', 'utf8')
  const b2 = createCollabBoard({ stateDir: dir })
  assert.equal(b2.items('proj').length, 2, '重启回读工作项')
  assert.equal(b2.items('proj').find((i) => i.id === 'b-1')?.state, 'review', '项状态经事件回读')
  assert.equal(b2.claimPolicy('proj'), 'lead-only', '认领策略回读')
  assert.equal(b2.journal('proj').length, 2, '日志经事件回读(半行跳过)')
  assert.equal(b2.journal('proj')[0]!.text, '发现 X', '日志正文回读')
  // 模型工具仅「提议·认领·交复核·读」方向(核准/复核/策略/丢弃/指派仅宿主/UI)
  const app = await createDurableApp({ stateDir: dir, extensions: [b2.extension] })
  try {
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    for (const n of ['journal_append', 'board_propose', 'board_claim', 'board_submit', 'board_view', 'sleep_for']) {
      assert.ok(names.includes(n), `registry 应含 ${n}`)
    }
    assert.ok(
      !names.some((n) => /(approve|verify|policy|drop|assign)/i.test(n)),
      '无核准/复核/策略/丢弃/指派写工具(AI 不得自行建项/自评完成/改策略)',
    )
  } finally {
    await app.close()
  }
})

await test('collab-board:selfwake 节拍 —— 无变化翻倍封顶 20 + 有变化收紧回基准 3 + sleep_for clamp', async () => {
  const dir = freshDir('collab-selfwake')
  const events: CollabEvent[] = []
  const board = createCollabBoard({ stateDir: dir, onEvent: (e) => events.push(e) })
  board.propose('proj', [{ title: 'A' }], 'agent')
  board.approveProposals('proj', [], 'host')
  // sleep_for clamp(须为正整数;超封顶收敛到 maxIntervalMin)
  assert.throws(() => board.sleepFor('s-1', 'proj', 0), /分钟数非法/, '0 抛错')
  assert.throws(() => board.sleepFor('s-1', 'proj', -2), /分钟数非法/, '负数抛错')
  assert.equal(board.sleepFor('s-1', 'proj', 50).intervalMin, 20, '封顶 maxIntervalMin(缺省 20)')
  assert.ok(typeof board.selfwake('s-1')?.nextAt === 'number', 'sleep_for 记录下次唤醒')
  // 首唤醒:视作有变化 → 收紧回基准 3
  const w1 = board.wake('s-1', 'proj')
  assert.equal(w1.changed, true, '首次唤醒视为有变化')
  assert.equal(w1.state.intervalMin, 3, '收紧回基准(缺省 3)')
  assert.equal(w1.digest.boardId, 'proj', '唤醒携带 board digest')
  // 无变化 → 间隔翻倍 6 → 12 → 20(封顶) → 20
  const w2 = board.wake('s-1', 'proj')
  assert.equal(w2.changed, false, '板上无变化')
  assert.equal(w2.state.intervalMin, 6, 'double the interval')
  assert.equal(board.wake('s-1', 'proj').state.intervalMin, 12)
  assert.equal(board.wake('s-1', 'proj').state.intervalMin, 20, 'cap ~20 minutes')
  assert.equal(board.wake('s-1', 'proj').state.intervalMin, 20, '封顶后不再增长')
  // 有变化 → 收紧回基准
  board.propose('proj', [{ title: 'B' }], 'agent')
  const w3 = board.wake('s-1', 'proj')
  assert.equal(w3.changed, true, '板上新增项 = 有变化')
  assert.equal(w3.state.intervalMin, 3, '有变化收紧回基准')
  assert.equal(w3.digest.open.length, 2, 'digest 未完结项计数随板同步')
  // 事件链:scheduled 一次 + fired 六次
  const kinds = events.map((e) => e.kind)
  assert.equal(kinds.filter((k) => k === 'selfwake.scheduled').length, 1, 'sleep_for 发 scheduled')
  assert.equal(kinds.filter((k) => k === 'selfwake.fired').length, 6, '每次 wake 发 fired')
})

await test('collab-board:cli-app 装配 —— topic collab.board 广播 + /api/collab/* + 未装配降级', async () => {
  const dir = freshDir('collab-brandapp')
  const app = await createCliApp({ stateDir: dir, consolePort: 0 })
  try {
    assert.ok(app.collabBoard, '恒装配应暴露 collabBoard')
    const names = app.registry.snapshot().tools().map((e) => e.tool.name)
    assert.ok(
      names.includes('journal_append') && names.includes('board_view') && names.includes('sleep_for'),
      'cli-app registry 应含协作工具',
    )
    // dataBus 精确 topic 订阅(→ SSE 直达 renderer)
    const topics: string[] = []
    const unsub = app.capability.dataBus.subscribe('collab.board', (m) => {
      topics.push((m.payload as { kind: string }).kind)
    })
    const created = app.collabBoard.propose('proj', [{ title: 'A' }], 'agent')
    app.collabBoard.approveProposals('proj', [], 'host')
    app.collabBoard.claim(created[0]!.id, 'worker-1')
    assert.deepEqual(
      topics,
      ['board.item.proposed', 'board.item.approved', 'board.item.claimed'],
      '协作事件应广播到 topic collab.board',
    )
    unsub()

    const base = `http://127.0.0.1:${app.consolePort}`
    // GET /api/collab/boards/:id(只读视图 items + digest + journal)
    const res = await fetch(`${base}/api/collab/boards/proj`)
    assert.equal(res.status, 200)
    const body = (await res.json()) as {
      enabled: boolean
      claimPolicy: string
      items: Array<{ id: string; state: string }>
      journal: unknown[]
      digest: { counts: Record<string, number> }
    }
    assert.equal(body.enabled, true)
    assert.equal(body.claimPolicy, 'open')
    assert.deepEqual(body.items.map((i) => [i.id, i.state]), [['b-1', 'claimed']], '视图投影项状态')
    assert.equal(body.digest.counts.claimed, 1, '视图携带 digest')
    // PUT 认领策略(宿主/UI)
    const put = await fetch(`${base}/api/collab/boards/proj/claim-policy`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ policy: 'lead-only', by: 'host' }),
    })
    assert.equal(put.status, 200)
    assert.deepEqual(await put.json(), { boardId: 'proj', claimPolicy: 'lead-only' })
    // POST 核准提议(宿主/UI 建项)
    app.collabBoard.propose('proj', [{ title: 'B' }], 'agent')
    const appr = await fetch(`${base}/api/collab/boards/proj/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['b-2'], by: 'host' }),
    })
    assert.equal(appr.status, 200)
    assert.equal((await appr.json() as { approved: Array<{ state: string }> }).approved[0]!.state, 'open')
    // POST 复核落定(宿主/UI)
    app.collabBoard.submit('b-1', 'worker-1')
    const ver = await fetch(`${base}/api/collab/items/b-1/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'done', by: 'host' }),
    })
    assert.equal(ver.status, 200)
    assert.equal((await ver.json() as { item: { state: string } }).item.state, 'done')
    // GET /api/collab/selfwake(自唤醒节拍状态)
    app.collabBoard.sleepFor('s-1', 'proj', 4)
    const sw = (await (await fetch(`${base}/api/collab/selfwake?sessionId=s-1`)).json()) as {
      enabled: boolean
      state: { intervalMin: number } | null
    }
    assert.equal(sw.enabled, true)
    assert.equal(sw.state?.intervalMin, 4, '自唤醒状态投影')
  } finally {
    await app.close()
  }

  // 未装配:collabBoard:false → 字段缺省 + 端点诚实降级
  const dir2 = freshDir('collab-off')
  const app2 = await createCliApp({ stateDir: dir2, consolePort: 0, collabBoard: false })
  try {
    assert.equal(app2.collabBoard, undefined, 'collabBoard:false 不装配')
    const base = `http://127.0.0.1:${app2.consolePort}`
    const g = (await (await fetch(`${base}/api/collab/boards/proj`)).json()) as { enabled: boolean }
    assert.equal(g.enabled, false, '未装配 GET 视图诚实降级')
    const gs = (await (await fetch(`${base}/api/collab/selfwake?sessionId=s-1`)).json()) as {
      enabled: boolean
      state: unknown
    }
    assert.deepEqual(gs, { enabled: false, sessionId: 's-1', state: null }, '未装配 selfwake 诚实降级')
    const put = await fetch(`${base}/api/collab/boards/proj/claim-policy`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ policy: 'lead-only' }),
    })
    assert.equal(put.status, 501, '未装配写端点 501')
  } finally {
    await app2.close()
  }
})

// ---------------------------------------------------------------------------
// compaction(OPE-27:长会话上下文自动压缩,对齐 OpenWorker coworker/compaction.py)
// ---------------------------------------------------------------------------

await test('compaction:token 数学 —— 0.8×window 与 cap 取小 + 字符估算', () => {
  assert.equal(triggerTokens(200_000), 160_000, '0.8 × 200k')
  assert.equal(triggerTokens(1_000_000), 250_000, '1M 窗口被 cap 250k 截断')
  assert.equal(triggerTokens(), 102_400, '缺省 128k 窗口')
  assert.equal(triggerTokens(200_000, { thresholdPct: 0.5, capTokens: 90_000 }), 90_000, '自定义取小')
  assert.equal(shouldCompact(160_000, 200_000), true, '达到阈值即压缩')
  assert.equal(shouldCompact(159_999, 200_000), false, '阈值以下不压缩')
  const msgs: CompactionMessage[] = [{ role: 'user', content: 'x'.repeat(400) }]
  assert.equal(estimateTokens(msgs), Math.floor(JSON.stringify(msgs[0]).length / 4), '字符数/4')
})

await test('compaction:boundary —— user 优先 / 巨型最新轮退 assistant / 无物可摘', () => {
  const msgs: CompactionMessage[] = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'A'.repeat(2000) },
    { role: 'assistant', content: 'ack' },
    { role: 'user', content: 'q2' },
    { role: 'assistant', content: 'a2' },
  ]
  assert.equal(pickBoundary(msgs, { keepTokens: 200 }), 3, '最早能塞进 keep 预算的 user 边界')

  const giant: CompactionMessage[] = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'B'.repeat(4000) },
    { role: 'user', content: 'go' },
    { role: 'assistant', content: 'B'.repeat(4000) },
  ]
  assert.equal(pickBoundary(giant, { keepTokens: 100 }), 4, '巨型最新轮 → assistant 边界')

  assert.equal(pickBoundary(giant, { keepTokens: 100_000 }), undefined, '全部塞得下 → 无物可摘')
  assert.equal(pickBoundary([], { keepTokens: 100 }), undefined, '空清单 → undefined')
})

await test('compaction:机械提取 —— 写文件/命令退出码/产物/工具清单', () => {
  const span: CompactionMessage[] = [
    { role: 'user', content: 'go' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [
        { id: 't1', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/a.ts' }) } },
        { id: 't2', function: { name: 'run_shell', arguments: JSON.stringify({ command: 'npm test --yes' }) } },
        { id: 't3', function: { name: 'run_shell', arguments: JSON.stringify({ command: 'npm run build' }) } },
        { id: 't4', function: { name: 'publish_artifact', arguments: JSON.stringify({ url: 'https://x/y' }) } },
      ],
    },
    { role: 'tool', tool_call_id: 't1', content: 'ok' },
    { role: 'tool', tool_call_id: 't2', content: JSON.stringify({ exit_code: 0 }) },
    { role: 'tool', tool_call_id: 't3', content: JSON.stringify({ exit_code: 2 }) },
    { role: 'tool', tool_call_id: 't4', content: 'done' },
  ]
  const state = extractWorkingState(span)
  assert.ok(state.includes('- src/a.ts'), '写文件清单')
  assert.ok(state.includes('npm test --yes  [ok]'), '命令 + 成功退出码')
  assert.ok(state.includes('npm run build  [exit 2]'), '命令 + 失败退出码')
  assert.ok(state.includes('- https://x/y'), '产物清单')
  assert.ok(
    state.includes('Tools used in the summarized span: publish_artifact, run_shell, write_file'),
    '工具清单排序去重',
  )
  assert.equal(extractWorkingState([{ role: 'user', content: 'hi' }]), '', '无工具记录 → 空串')
})

await test('compaction:用户消息 —— 清洗裁剪 + 40 条封顶累计 dropped', () => {
  assert.deepEqual(extractUserMessages([{ role: 'user', content: 'a\n\n  b' }]), ['a b'], '空白折叠')
  assert.deepEqual(
    extractUserMessages([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'c' },
          { type: 'image_url', image_url: { url: 'x' } },
        ],
      },
    ]),
    ['c [image]'],
    '图片占位',
  )
  assert.equal(extractUserMessages([{ role: 'user', content: 'x'.repeat(700) }])[0]!.length, 600, '逐条裁剪')
  const many = Array.from({ length: 45 }, (_, i) => `u${i}`)
  const capped = capUserMessages(many, { priorDropped: 3 })
  assert.equal(capped.messages.length, 40, '封顶 40')
  assert.equal(capped.messages[0], 'u5', '保留最新 40 条')
  assert.equal(capped.dropped, 8, '累计 dropped = 3 + 5')
  assert.deepEqual(capUserMessages(['a', 'b']).messages, ['a', 'b'], '未超限原样返回')
})

await test('compaction:摘要失败 → 无 LLM trim 兜底 + summaryError 记录', async () => {
  const msgs: CompactionMessage[] = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'A'.repeat(2000) },
    { role: 'assistant', content: 'ack' },
    { role: 'user', content: 'q2' },
    { role: 'assistant', content: 'a2' },
  ]
  const dir = freshDir('compaction-trim')
  const events: CompactionEvent[] = []
  const comp = createCompaction({
    stateDir: dir,
    contextWindow: 1000,
    summarizer: () => {
      throw new Error('boom')
    },
    onEvent: (event) => events.push(event),
  })
  const res = await comp.compact('s-1', msgs, { force: true })
  assert.equal(res.trimmed, true, '降级 trim')
  assert.equal(res.summaryError, 'boom', '记录摘要器失败原因')
  assert.ok(res.state, '仍有确定性机械状态')
  assert.equal(events[0]!.kind, 'compaction.trimmed', '事件为 trimmed')

  const dir2 = freshDir('compaction-empty')
  const comp2 = createCompaction({ stateDir: dir2, contextWindow: 1000, summarizer: () => '   ' })
  const res2 = await comp2.compact('s-1', msgs, { force: true })
  assert.equal(res2.trimmed, true, '空摘要同样降级')
  assert.equal(res2.summaryError, 'summarizer returned an empty summary', '空摘要视为失败')
})

await test('compaction:outbound 视图 —— 压缩块打头 + canonical 不改 + 无状态原样', async () => {
  const msgs: CompactionMessage[] = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'A'.repeat(2000) },
    { role: 'assistant', content: 'ack' },
    { role: 'user', content: 'q2' },
    { role: 'assistant', content: 'a2' },
  ]
  const before = JSON.stringify(msgs)
  const dir = freshDir('compaction-outbound')
  const comp = createCompaction({
    stateDir: dir,
    contextWindow: 1000,
    summarizer: () => 'SUMMARY-TEXT',
  })
  assert.equal(comp.shouldCompact(msgs), false, '小会话不触发')
  assert.equal(comp.shouldCompact([{ role: 'user', content: 'x'.repeat(4000) }]), true, '估算信号可达阈值')

  const res = await comp.compact('s-1', msgs, { force: true })
  assert.equal(res.trimmed, false, '摘要路径')
  assert.equal(res.state!.boundaryIndex, 3, 'keep 200 → 边界 3')

  const out = comp.outbound('s-1', msgs)
  assert.equal(out.length, 4, 'system + 压缩块 + 尾段 2 条')
  assert.equal(out[0]!.role, 'system', 'system 保留在头部')
  const block = String(out[1]!.content)
  assert.ok(block.startsWith('<compacted-history>'), '压缩块打头')
  assert.ok(block.includes('SUMMARY-TEXT'), '摘要注入')
  assert.ok(block.includes('Continue where you left off'), '续接契约')
  assert.deepEqual(out.slice(2), msgs.slice(3), '尾段逐字保留')
  assert.equal(JSON.stringify(msgs), before, 'canonical transcript 永不改动')
  assert.equal(applyToOutbound(msgs, undefined), msgs, '无状态原样返回同一引用')
})

await test('compaction:超限检测 —— 8 类 provider 文案', () => {
  const markers = [
    'context_length_exceeded',
    'maximum context length',
    'context window',
    'prompt is too long',
    'input is too long',
    'too many tokens',
    'input length and `max_tokens` exceed',
    'exceeds the maximum number of tokens',
  ]
  for (const marker of markers) {
    assert.equal(isContextOverflow(new Error(`400 provider: ${marker}`)), true, marker)
  }
  assert.equal(isContextOverflow(new Error('rate limited')), false, '无关错误不误判')
  assert.equal(isContextOverflow('CONTEXT_LENGTH_EXCEEDED'), true, '字符串大小写不敏感')
})

await test('compaction:事件落盘 + 重启回读 + reset 最后一条胜出', async () => {
  const msgs: CompactionMessage[] = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'A'.repeat(2000) },
    { role: 'assistant', content: 'ack' },
    { role: 'user', content: 'q2' },
    { role: 'assistant', content: 'a2' },
  ]
  const dir = freshDir('compaction-persist')
  const comp = createCompaction({ stateDir: dir, contextWindow: 1000, summarizer: () => 'S1' })
  const res = await comp.compact('s-1', msgs, { force: true })
  assert.equal(res.state!.summaryText, 'S1')

  const reopened = createCompaction({ stateDir: dir })
  assert.equal(reopened.state('s-1')?.boundaryIndex, 3, '重启回读边界')
  assert.equal(reopened.state('s-1')?.summaryText, 'S1', '重启回读摘要')

  reopened.reset('s-1')
  assert.equal(reopened.state('s-1'), undefined, 'reset 清空')
  const third = createCompaction({ stateDir: dir })
  assert.equal(third.state('s-1'), undefined, 'reset 落盘 → 重启仍为空(最后一条胜出)')
})

await test('compaction:cli-app 装配 —— topic compaction + /api/compaction 只读 + 未装配降级', async () => {
  const dir = freshDir('compaction-brandapp')
  const app = await createCliApp({ stateDir: dir, consolePort: 0, compaction: { contextWindow: 1000 } })
  try {
    const names = app.registry.snapshot().tools().map((entry) => entry.tool.name)
    assert.ok(names.includes('compaction_status'), '只读工具已装配')

    const seen: string[] = []
    app.capability.dataBus.subscribe('compaction', (message) => {
      seen.push((message.payload as CompactionEvent).kind)
    })

    const msgs: CompactionMessage[] = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'A'.repeat(2000) },
      { role: 'assistant', content: 'ack' },
      { role: 'user', content: 'q2' },
      { role: 'assistant', content: 'a2' },
    ]
    const res = await app.compaction!.compact('s-1', msgs, { force: true })
    assert.equal(res.trimmed, true, '无摘要器 → trim 兜底')
    assert.deepEqual(seen, ['compaction.trimmed'], '事件经数据总线上桥')

    const base = `http://127.0.0.1:${app.consolePort}`
    const view = (await (await fetch(`${base}/api/compaction?sessionId=s-1&contextWindow=1000`)).json()) as {
      enabled: boolean
      triggerTokens: number
      keepTokens: number
      state: { boundary_index: number } | null
    }
    assert.equal(view.enabled, true)
    assert.equal(view.triggerTokens, 800, '1000 窗口 → 800')
    assert.equal(view.keepTokens, 200, 'keep 25%')
    assert.equal(view.state!.boundary_index, res.state!.boundaryIndex, '投影与内存状态一致')

    const empty = (await (await fetch(`${base}/api/compaction?sessionId=none`)).json()) as {
      triggerTokens: number
      keepTokens: number
      state: unknown
    }
    assert.equal(empty.triggerTokens, 800, '缺省窗口回落到装配值')
    assert.equal(empty.keepTokens, 200)
    assert.equal(empty.state, null)

    for (const route of ['compact', 'reset']) {
      const post = await fetch(`${base}/api/compaction/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 's-1' }),
      })
      assert.equal(post.status, 501, `${route} 写端点 501(AI 不得自触发)`)
    }
  } finally {
    await app.close()
  }

  const dir2 = freshDir('compaction-off')
  const app2 = await createCliApp({ stateDir: dir2, consolePort: 0, compaction: false })
  try {
    assert.equal(app2.compaction, undefined, 'compaction:false 不装配')
    const names2 = app2.registry.snapshot().tools().map((entry) => entry.tool.name)
    assert.equal(names2.includes('compaction_status'), false, '未装配无只读工具')
    const base = `http://127.0.0.1:${app2.consolePort}`
    const view = (await (await fetch(`${base}/api/compaction?sessionId=s-1`)).json()) as {
      enabled: boolean
      sessionId: string
      triggerTokens: number
      keepTokens: number
      state: unknown
    }
    assert.deepEqual(view, {
      enabled: false,
      sessionId: 's-1',
      triggerTokens: 102_400,
      keepTokens: 25_600,
      state: null,
    }, '未装配 GET 诚实降级')
    const post = await fetch(`${base}/api/compaction/compact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 's-1' }),
    })
    assert.equal(post.status, 501, '未装配写端点 501')
  } finally {
    await app2.close()
  }
})

// ---------------------------------------------------------------------------
console.log(`\n${failed === 0 ? '全部通过' : '存在失败'}:${passed} passed, ${failed} failed`)
if (failed > 0) process.exitCode = 1
