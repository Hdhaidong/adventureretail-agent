// durable/task-queue-native.ts — 持久化任务队列(官方 pi-durable 原语版,SAW v2 迁移 m1-1)。
// 与旧 task-queue.ts 并行(M2 收口前旧模块保留):治理语义/事件流/工具面与旧版对齐,
// 底座从「自研 JSONL replay 重建状态」换成官方原语:
//   - 任务元数据真相源 = defineDoc session 单例(ar.task.queue.store;旧 tasks.jsonl 降级为审计流)
//   - 每次运行落为一个官方任务(defineTask 'ar.task.queue.run',单 phase,terminal outcome 收结果)
//   - service 经 Harness(extends Session).commit/tx.createTask 建单,waitForTask 收 SettledTask
// 治理策略(cron 重排/重试退避/失败隔离/手动时钟 tick)留在 service 层;单次执行落官方任务。
// 六态机/三触发/catchup 语义/denied 直隔离/cron 轮间记账/cancel/claim/runNow 语义逐条移植旧版。

import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { copyJson, type Context } from '@earendil-works/chord'
import {
  ROOT_CONVERSATION_ID,
  defineDoc,
  defineExtension,
  defineTask,
  defineTool,
  type Extension,
  type Harness,
  type SettledTask,
  type Tx,
} from '@earendil-works/pi-durable'
// 治理类型本地 type alias:官方 Doc/Task 泛型约束 JsonObject,interface 无隐式索引签名、
// type alias 有;字段与旧 task-queue.ts 逐字一致,M2 删旧模块后本模块即单一真相源。
// TaskQueueOptions/TaskQueueService(消费方契约)仍自旧模块 re-export。
export type { TaskQueueOptions, TaskQueueService } from './task-queue.ts'

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'quarantined' | 'cancelled'
export type RunTrigger = 'schedule' | 'catchup' | 'manual'
export type RunStatus = 'ok' | 'error' | 'denied'
/** 协作认领状态(PK-8,对齐 OpenWorker team_settings.claims) */
export type ClaimState = 'open' | 'claimed' | 'done'
/** 任务创建者身份(PK-8,对齐 OpenWorker team_items.creator;区分宿主创建 vs AI 生成) */
export type TaskCreator = 'host' | 'agent' | 'claim'

export type TaskSchedule = {
  /** once=单次(到期跑一次);cron=周期(每次成功后重排) */
  kind: 'once' | 'cron'
  /** kind=once 的触发时刻(ISO);缺省 = 创建即到期 */
  at?: string
  /** kind=cron 的表达式:5 字段(分 时 日 月 周),支持 * / n a-b a,b,c */
  cron?: string
  /** 记录用(对齐 OpenWorker 字段);执行按宿主本地时区 */
  timezone?: string
}

export type QueuedTask = {
  id: string
  title: string
  instructions: string
  /** null = 手动任务(仅 task_run 触发) */
  schedule: TaskSchedule | null
  status: TaskStatus
  /** 本轮调度内已尝试次数(成功或进入新一轮调度时清零) */
  attempts: number
  /** 连续失败轮数(隔离判定) */
  failStreak: number
  /** 总运行次数(含失败) */
  runCount: number
  /** 最近一次运行结果 */
  lastStatus: RunStatus | null
  /** 下次调度时刻(ISO);null = 不自动调度 */
  nextRunAt: string | null
  /** 失败重试时刻(ISO);due 判定 = pending 且 (retryAt ?? nextRunAt) <= now */
  retryAt: string | null
  createdAt: string
  updatedAt: string
  lastError?: string
  /** 单轮调度内最大尝试次数 */
  maxAttempts: number
  /** 最大运行次数;0 = 不限 */
  maxRuns: number
  /** 连续失败多少轮后隔离 */
  quarantineAfterRounds: number
  /** 该任务运行时允许免审的工具名单(对齐 OpenWorker always_allowed_tools;记录用) */
  alwaysAllowedTools?: string[]
  /** 完成时是否通知(对齐 OpenWorker notify_on_completion;记录用) */
  notifyOnCompletion?: boolean
  /** 认领人:空 = 未分配(可认领);填 = 已认领(对齐 OpenWorker team_items.assignee) */
  assignee?: string
  /** 协作状态;缺省 = 未启用协作(对齐 team_settings.claims) */
  claimState?: ClaimState
  /** 认领/完成判定条件(对齐 team_items.criteria;自由文本,由宿主解释,底座不做业务判定) */
  claimCriteria?: string
  /** 创建者身份(对齐 team_items.creator) */
  createdBy?: TaskCreator
}

export type TaskRun = {
  runId: string
  taskId: string
  trigger: RunTrigger
  startedAt: string
  finishedAt: string | null
  status: RunStatus | null
  error?: string
  outputSummary?: string
}

export type TaskRunResult = {
  status: RunStatus
  output?: string
  error?: string
}

/** 执行器:任务到期时被调用;抛异常按 error 处理,返回 denied 则隔离不重试 */
export type TaskExecutor = (task: QueuedTask, run: TaskRun) => Promise<TaskRunResult> | TaskRunResult

export type TaskQueueEvent =
  | { time: string; kind: 'task.created'; task: QueuedTask }
  | { time: string; kind: 'task.updated'; task: QueuedTask }
  | { time: string; kind: 'task.removed'; id: string }
  | { time: string; kind: 'task.claimed'; task: QueuedTask }
  | { time: string; kind: 'run.started'; run: TaskRun }
  | { time: string; kind: 'run.finished'; run: TaskRun }

const PLAIN = { omitUndefinedProperties: true } as const

// ---------------------------------------------------------------------------
// cron 最小匹配器(5 字段:分 时 日 月 周;不引第三方依赖)——与旧版逐行一致
// ---------------------------------------------------------------------------

function parseCronField(spec: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>()
  for (const part of spec.split(',')) {
    const [range, stepRaw] = part.split('/')
    const step = stepRaw ? Number(stepRaw) : 1
    if (!Number.isInteger(step) || step < 1) return null
    let lo = min
    let hi = max
    if (range !== undefined && range !== '*') {
      const dash = range.indexOf('-')
      if (dash >= 0) {
        lo = Number(range.slice(0, dash))
        hi = Number(range.slice(dash + 1))
      } else {
        lo = hi = Number(range)
      }
      if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < min || hi > max || lo > hi) return null
    }
    for (let v = lo; v <= hi; v += step) out.add(v)
  }
  return out
}

/** 周字段 0/7 均视为周日 */
function parseDow(spec: string): Set<number> | null {
  const base = parseCronField(spec, 0, 7)
  if (!base) return null
  if (base.has(7)) {
    base.delete(7)
    base.add(0)
  }
  return base
}

function parseCron(cron: string): {
  minute: Set<number>
  hour: Set<number>
  dom: Set<number>
  month: Set<number>
  dow: Set<number>
  domAny: boolean
  dowAny: boolean
} | null {
  const fields = cron.trim().split(/\s+/)
  if (fields.length !== 5) return null
  const minute = parseCronField(fields[0] ?? '', 0, 59)
  const hour = parseCronField(fields[1] ?? '', 0, 23)
  const dom = parseCronField(fields[2] ?? '', 1, 31)
  const month = parseCronField(fields[3] ?? '', 1, 12)
  const dow = parseDow(fields[4] ?? '')
  if (!minute || !hour || !dom || !month || !dow) return null
  return {
    minute,
    hour,
    dom,
    month,
    dow,
    domAny: fields[2] === '*',
    dowAny: fields[4] === '*',
  }
}

function cronMatches(parsed: NonNullable<ReturnType<typeof parseCron>>, d: Date): boolean {
  if (!parsed.minute.has(d.getMinutes())) return false
  if (!parsed.hour.has(d.getHours())) return false
  if (!parsed.month.has(d.getMonth() + 1)) return false
  const domHit = parsed.dom.has(d.getDate())
  const dowHit = parsed.dow.has(d.getDay())
  // 标准 cron 语义:日与周均限定时取 OR,否则 AND
  if (!parsed.domAny && !parsed.dowAny) return domHit || dowHit
  return domHit && dowHit
}

/** 从 from 之后寻找下一匹配分钟;上限 366 天(找不到 = 永不匹配,如 2 月 30 日) */
function nextCronTime(cron: string, from: Date): Date | null {
  const parsed = parseCron(cron)
  if (!parsed) return null
  const cursor = new Date(from.getTime())
  cursor.setSeconds(0, 0)
  cursor.setMinutes(cursor.getMinutes() + 1)
  const limit = 366 * 24 * 60
  for (let i = 0; i < limit; i++) {
    if (cronMatches(parsed, cursor)) return new Date(cursor.getTime())
    cursor.setMinutes(cursor.getMinutes() + 1)
  }
  return null
}

function taskSummary(t: QueuedTask): string {
  const parts = [
    `id=${t.id}`,
    `「${t.title}」`,
    `status=${t.status}`,
    `runs=${t.runCount}`,
    `last=${t.lastStatus ?? '-'}`,
    `attempts=${t.attempts}/${t.maxAttempts}`,
  ]
  if (t.schedule?.kind === 'cron') parts.push(`cron="${t.schedule.cron ?? ''}"`)
  if (t.nextRunAt) parts.push(`next=${t.nextRunAt}`)
  if (t.claimState) {
    parts.push(`claim=${t.claimState}`)
    if (t.assignee) parts.push(`assignee=${t.assignee}`)
  }
  return parts.join(' ')
}

// ---------------------------------------------------------------------------
// 任务元数据真相源:session 单例 Doc
// ---------------------------------------------------------------------------

type TaskQueueStoreState = {
  /** 已分配任务序号(t-N) */
  seq: number
  /** 已分配运行序号(r-N) */
  runSeq: number
  /** 任务表(key=任务 id) */
  tasks: Record<string, QueuedTask>
}

function initialStore(): TaskQueueStoreState {
  return { seq: 0, runSeq: 0, tasks: {} }
}

export const TaskQueueStoreDoc = defineDoc<TaskQueueStoreState>({
  kind: 'ar.task.queue.store',
  version: 1,
  scope: 'session',
  initial: initialStore,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.task.queue.store: 无法迁移版本 ${fromVersion}`)
    return value as TaskQueueStoreState
  },
})

// ---------------------------------------------------------------------------
// 官方任务:单次治理运行(R = TaskRunResult,executor 三态经 completed outcome 传递)
// ---------------------------------------------------------------------------

type GovernedRunInput = {
  /** 运行开始时任务快照(status=running,runCount 已计) */
  task: QueuedTask
  /** 运行记录(started 态) */
  run: TaskRun
}

type GovernedRunState = GovernedRunInput & {
  phase: 'run'
}

// ---------------------------------------------------------------------------
// service 接口(旧 TaskQueueService 形状;Doc 事务化后查询/变更方法均 async)
// ---------------------------------------------------------------------------

export interface NativeTaskQueueOptions {
  stateDir: string
  /** 任务执行器;缺省空跑(返回 ok) */
  executor?: TaskExecutor
  /** 调度轮询间隔;0 = 不自动轮询(默认 30000) */
  intervalMs?: number
  /** 失败重试延迟(默认 60s) */
  retryDelayMs?: number
  /** 单轮调度默认最大尝试次数(默认 3) */
  maxAttempts?: number
  /** 连续失败默认隔离轮数(默认 3) */
  quarantineAfterRounds?: number
  /** 内存保留最近运行条数(默认 500) */
  runBufferLimit?: number
  /** 事件回调:每次事件落盘后触发(异常不阻断队列) */
  onEvent?: (event: TaskQueueEvent) => void
}

export interface NativeTaskQueueService {
  readonly extension: Extension
  create(input: {
    title: string
    instructions: string
    schedule?: TaskSchedule
    maxAttempts?: number
    maxRuns?: number
    quarantineAfterRounds?: number
    alwaysAllowedTools?: string[]
    notifyOnCompletion?: boolean
    assignee?: string
    claimState?: ClaimState
    claimCriteria?: string
    createdBy?: TaskCreator
  }): Promise<QueuedTask>
  list(): Promise<QueuedTask[]>
  get(id: string): Promise<QueuedTask | undefined>
  cancel(id: string): Promise<QueuedTask>
  /** 认领任务(协作元数据,不改执行语义): open/未启用 → claimed,写 assignee,落 task.claimed 事件;同 assignee 幂等 */
  claim(id: string, assignee: string): Promise<QueuedTask>
  /** 手动立即执行(trigger=manual);允许对 quarantined/failed 手动重试 */
  runNow(id: string): Promise<TaskRun>
  /** 调度检查:执行所有到期任务;now 可注入(测试用);返回本次触发的运行 */
  tick(now?: Date): Promise<TaskRun[]>
  /** 启动自动轮询;intervalMs 覆盖构造参数 */
  start(intervalMs?: number): void
  stop(): void
  /** 最近运行记录(新 → 旧;进程内存,重启后由 Doc 恢复任务态) */
  runs(limit?: number): TaskRun[]
  /** 构造时的崩溃恢复任务数(元数据遗留 running → 回 pending) */
  readonly recoveredCount: number
}

// ---------------------------------------------------------------------------
// 主闭包
// ---------------------------------------------------------------------------

export async function createTaskQueueNative(
  harness: Harness,
  opts: NativeTaskQueueOptions,
): Promise<NativeTaskQueueService> {
  const context: Context = BACKGROUND_CONTEXT
  const file = join(opts.stateDir, 'tasks.jsonl').replaceAll('\\', '/')
  const retryDelayMs = opts.retryDelayMs ?? 60_000
  const defaultMaxAttempts = opts.maxAttempts ?? 3
  const defaultQuarantineRounds = opts.quarantineAfterRounds ?? 3
  const runBufferLimit = opts.runBufferLimit ?? 500

  const runBuffer: TaskRun[] = []
  /** 进程启动时刻:tick 时 nextRunAt 早于此 → catchup(重启补跑) */
  const recoveredAt = new Date()

  /** 单次治理运行的官方任务执行器(executor 闭包自工厂参数) */
  const governedRunTask = defineTask<GovernedRunInput, GovernedRunState, TaskRunResult, object>({
    name: 'ar.task.queue.run',
    version: 1,
    initial(input) {
      return { phase: 'run', task: input.task, run: input.run }
    },
    phases: {
      run: async (task, runtime, ctx) => {
        const { task: queued, run } = task.state.checkpoint
        const executor = opts.executor ?? (() => ({ status: 'ok' as const, output: '(未配置执行器,空跑)' }))
        let result: TaskRunResult
        try {
          result = await executor(queued, run)
        } catch (error) {
          result = { status: 'error', error: String(error) }
        }
        await runtime.commit(
          () => ({
            status: 'terminal' as const,
            outcome: { status: 'completed' as const, result },
          }),
          ctx,
        )
      },
    },
    abort: async (_task, runtime, ctx) => {
      await runtime.commit(
        () => ({
          status: 'terminal' as const,
          outcome: { status: 'aborted' as const, reason: '任务队列运行被中止' },
        }),
        ctx,
      )
    },
  })

  function append(event: TaskQueueEvent): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断状态(对齐 DataBus 容错);元数据真相源在官方 Doc
    }
    try {
      opts.onEvent?.(event)
    } catch {
      // 回调异常不阻断队列(通知失败仅丢失一次事件)
    }
  }

  /** 元数据事务:tx.doc 直改(官方 Draft 语义),copyJson 快照离开事务 */
  function mutate<T>(change: (store: TaskQueueStoreState) => T | Promise<T>): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(TaskQueueStoreDoc)
      return change(doc)
    }, context)
  }

  async function readStore(): Promise<TaskQueueStoreState> {
    const snapshot = await harness.snapshot(TaskQueueStoreDoc, context)
    return snapshot ?? initialStore()
  }

  /** 计算调度时刻(直改 task;事务内 Draft 或新建对象均适用) */
  function scheduleNext(task: QueuedTask, now: Date): void {
    if (!task.schedule) {
      task.nextRunAt = null
      return
    }
    if (task.schedule.kind === 'once') {
      task.nextRunAt = task.schedule.at ?? now.toISOString()
      return
    }
    const cron = task.schedule.cron ?? ''
    const next = nextCronTime(cron, now)
    if (!next) {
      // cron 永不匹配:配置无效隔离(对齐 unrouted 隔离语义)
      task.nextRunAt = null
      task.status = 'quarantined'
      task.lastError = `cron 表达式在 366 天内无匹配:${cron}`
      return
    }
    task.nextRunAt = next.toISOString()
  }

  /** 治理分流:executor 结果 → 六态机推进(逐条移植旧 executeRun 后半段) */
  function applyRunOutcome(task: QueuedTask, result: TaskRunResult, now: Date): void {
    task.lastStatus = result.status
    if (result.status === 'ok') {
      task.attempts = 0
      task.failStreak = 0
      task.lastError = undefined
      // 认领联动(PK-8):已认领任务执行成功 → 认领闭环(claimed → done)
      if (task.claimState === 'claimed') task.claimState = 'done'
      if (task.maxRuns > 0 && task.runCount >= task.maxRuns) {
        task.status = 'done'
        task.nextRunAt = null
      } else if (task.schedule?.kind === 'cron') {
        task.status = 'pending'
        // 重排基准用本次运行的 now(tick 可注入时间),避免注入时钟与真实时钟错位导致同轮反复触发
        scheduleNext(task, now)
      } else if (task.schedule?.kind === 'once') {
        // once 任务:单次成功即完成
        task.status = 'done'
        task.nextRunAt = null
      } else {
        // 手动任务:成功后保持 pending(可反复手动触发)
        task.status = 'pending'
        task.nextRunAt = null
      }
    } else if (result.status === 'denied') {
      // 审批拒绝类:直接隔离,不重试(对齐 OpenWorker denied 语义)
      task.status = 'quarantined'
      task.lastError = result.error ?? '执行被拒绝(denied)'
      task.nextRunAt = null
    } else {
      // error:单轮内重试;耗尽 → failStreak+1;连续轮全败 → quarantined
      task.attempts += 1
      task.lastError = result.error ?? '执行失败'
      if (task.attempts < task.maxAttempts) {
        task.status = 'pending'
        task.retryAt = new Date(now.getTime() + retryDelayMs).toISOString()
      } else {
        task.failStreak += 1
        if (task.failStreak >= task.quarantineAfterRounds) {
          task.status = 'quarantined'
          task.nextRunAt = null
        } else if (task.schedule?.kind === 'cron') {
          // cron:一轮耗尽未达隔离阈值 → 回 pending 重排,下一轮继续(轮间失败记账靠 failStreak;
          // failed 不会被 due 判定选中,置 failed 会让任务永远进不了下一轮)
          task.status = 'pending'
          task.attempts = 0
          scheduleNext(task, now)
        } else {
          // once/手动:不再自动调度,保留 failed 供手动重试
          task.status = 'failed'
          task.nextRunAt = null
        }
      }
    }
  }

  /** 官方任务终局 → 旧 executor 结果三态(aborted/orphaned/faulted 均按 error 记) */
  function outcomeToResult(settled: SettledTask<TaskRunResult>): TaskRunResult {
    const outcome = settled.state.outcome
    if (outcome.status === 'completed') return outcome.result
    if (outcome.status === 'failed' || outcome.status === 'faulted') {
      return { status: 'error', error: outcome.error.message }
    }
    if (outcome.status === 'aborted') return { status: 'error', error: outcome.reason ?? '运行被中止' }
    return { status: 'error', error: outcome.reason } // orphaned
  }

  function pickDue(store: TaskQueueStoreState, now: Date): QueuedTask | undefined {
    const nowMs = now.getTime()
    const due = Object.values(store.tasks)
      .filter((t) => {
        if (t.status !== 'pending') return false
        const at = t.retryAt ?? t.nextRunAt
        if (!at) return false
        return Date.parse(at) <= nowMs
      })
      .sort((a, b) => a.id.localeCompare(b.id))
    return due[0]
  }

  /** 执行单次运行:元数据置 running → 官方任务承载执行 → 收割终局推进六态机 */
  async function executeRun(taskId: string, trigger: RunTrigger, now: Date): Promise<TaskRun> {
    // 1) 事务:原子分配 runId + 置 running
    const started = await mutate(async (store) => {
      const t = store.tasks[taskId]
      if (!t) throw new Error(`任务不存在:${taskId}`)
      store.runSeq += 1
      const run: TaskRun = {
        runId: `r-${store.runSeq}`,
        taskId,
        trigger,
        startedAt: now.toISOString(),
        finishedAt: null,
        status: null,
      }
      t.status = 'running'
      t.retryAt = null
      t.runCount += 1
      t.updatedAt = now.toISOString()
      return copyJson({ run, task: t }, PLAIN) as { run: TaskRun; task: QueuedTask }
    })
    const { run, task: runningTask } = started
    // 置 running 的元数据变更也发布事件(对齐旧版 executeRun:task.updated 先于 run.started)
    append({ time: runningTask.updatedAt, kind: 'task.updated', task: runningTask })
    append({ time: run.startedAt, kind: 'run.started', run })
    runBuffer.push({ ...run })
    while (runBuffer.length > runBufferLimit) runBuffer.shift()

    // 2) 官方任务承载单次运行;后台 + 重启弃置(遗留单由元数据恢复 + 下次 tick 重建)
    const nativeId = await harness.commit(
      (tx: Tx) =>
        tx.createTask(governedRunTask, { task: runningTask, run }, {
          ownership: { kind: 'conversation' },
          conversationId: ROOT_CONVERSATION_ID,
          background: true,
          abandonOnRestart: true,
        }),
      context,
    )
    const settled = await harness.waitForTask(nativeId, context)
    const result = outcomeToResult(settled)

    // 3) run 记录完结
    run.finishedAt = new Date().toISOString()
    run.status = result.status
    if (result.error) run.error = result.error
    if (result.output) run.outputSummary = result.output.slice(0, 200)
    append({ time: run.finishedAt, kind: 'run.finished', run })

    // 4) 治理分流(事务) + task.updated 事件
    const finalTask = await mutate((store) => {
      const t = store.tasks[taskId]
      if (!t) throw new Error(`任务不存在:${taskId}`)
      applyRunOutcome(t, result, now)
      t.updatedAt = new Date().toISOString()
      return copyJson(t, PLAIN) as QueuedTask
    })
    append({ time: finalTask.updatedAt, kind: 'task.updated', task: finalTask })

    // 5) runBuffer 覆盖 started 条目(保序:替换原位置)
    const idx = runBuffer.findIndex((r) => r.runId === run.runId)
    if (idx >= 0) runBuffer[idx] = { ...run }
    else {
      runBuffer.push({ ...run })
      while (runBuffer.length > runBufferLimit) runBuffer.shift()
    }
    return { ...run }
  }

  // -------------------------------------------------------------------------
  // 服务方法
  // -------------------------------------------------------------------------

  async function createTask(input: {
    title: string
    instructions: string
    schedule?: TaskSchedule
    maxAttempts?: number
    maxRuns?: number
    quarantineAfterRounds?: number
    alwaysAllowedTools?: string[]
    notifyOnCompletion?: boolean
    assignee?: string
    claimState?: ClaimState
    claimCriteria?: string
    createdBy?: TaskCreator
  }): Promise<QueuedTask> {
    const created = await mutate((store) => {
      const now = new Date()
      store.seq += 1
      const task: QueuedTask = {
        id: `t-${store.seq}`,
        title: input.title,
        instructions: input.instructions,
        schedule: input.schedule ?? null,
        status: 'pending',
        attempts: 0,
        failStreak: 0,
        runCount: 0,
        lastStatus: null,
        nextRunAt: null,
        retryAt: null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        maxAttempts: input.maxAttempts ?? defaultMaxAttempts,
        maxRuns: input.maxRuns ?? 0,
        quarantineAfterRounds: input.quarantineAfterRounds ?? defaultQuarantineRounds,
        ...(input.alwaysAllowedTools ? { alwaysAllowedTools: input.alwaysAllowedTools } : {}),
        ...(input.notifyOnCompletion !== undefined ? { notifyOnCompletion: input.notifyOnCompletion } : {}),
        ...(input.assignee !== undefined ? { assignee: input.assignee } : {}),
        ...(input.claimState !== undefined ? { claimState: input.claimState } : {}),
        ...(input.claimCriteria !== undefined ? { claimCriteria: input.claimCriteria } : {}),
        ...(input.createdBy !== undefined ? { createdBy: input.createdBy } : {}),
      }
      scheduleNext(task, now)
      // cron 无效:创建即隔离
      store.tasks[task.id] = task
      return copyJson(task, PLAIN) as QueuedTask
    })
    append({ time: created.updatedAt, kind: 'task.created', task: created })
    return created
  }

  async function listTasks(): Promise<QueuedTask[]> {
    const store = await readStore()
    return Object.values(store.tasks).sort((a, b) => a.id.localeCompare(b.id))
  }

  async function getTask(id: string): Promise<QueuedTask | undefined> {
    const store = await readStore()
    return store.tasks[id]
  }

  async function cancelTask(id: string): Promise<QueuedTask> {
    const { changed, task } = await mutate((store) => {
      const t = store.tasks[id]
      if (!t) throw new Error(`任务不存在:${id}`)
      if (t.status === 'running') throw new Error(`任务执行中,不可取消:${id}`)
      if (t.status === 'done' || t.status === 'cancelled') {
        return { changed: false, task: copyJson(t, PLAIN) as QueuedTask }
      }
      t.status = 'cancelled'
      t.nextRunAt = null
      t.retryAt = null
      t.updatedAt = new Date().toISOString()
      return { changed: true, task: copyJson(t, PLAIN) as QueuedTask }
    })
    if (changed) append({ time: task.updatedAt, kind: 'task.updated', task })
    return task
  }

  /**
   * 认领任务(PK-8 协作元数据,不改执行语义):
   * open/未启用 → claimed,写 assignee,落 task.claimed 事件;
   * 同 assignee 重复认领幂等;他人已认领/认领已完成 → 抛错。
   */
  async function claimTask(id: string, assignee: string): Promise<QueuedTask> {
    const claimed = await mutate((store) => {
      const t = store.tasks[id]
      if (!t) throw new Error(`任务不存在:${id}`)
      if (t.claimState === 'claimed' && t.assignee && t.assignee !== assignee) {
        throw new Error(`任务已被 ${t.assignee} 认领:${id}`)
      }
      if (t.claimState === 'done') throw new Error(`任务认领已完成:${id}`)
      t.claimState = 'claimed'
      t.assignee = assignee
      t.updatedAt = new Date().toISOString()
      return copyJson(t, PLAIN) as QueuedTask
    })
    append({ time: claimed.updatedAt, kind: 'task.claimed', task: claimed })
    return claimed
  }

  async function runNowInternal(id: string, now: Date): Promise<TaskRun> {
    await mutate((store) => {
      const t = store.tasks[id]
      if (!t) throw new Error(`任务不存在:${id}`)
      if (t.status === 'running') throw new Error(`任务已在执行中:${id}`)
      if (t.status === 'done') throw new Error(`任务已完成:${id}`)
      if (t.status === 'cancelled') throw new Error(`任务已取消:${id}`)
      // 手动重试 failed/quarantined:清失败记账,给一次全新机会
      if (t.status === 'failed' || t.status === 'quarantined') {
        t.status = 'pending'
        t.attempts = 0
        t.failStreak = 0
      }
      return undefined
    })
    return executeRun(id, 'manual', now)
  }

  // -------------------------------------------------------------------------
  // 崩溃恢复:构造时元数据遗留 running(上次进程死亡)→ 回 pending 不计失败;
  // 遗留官方运行单已 abandonOnRestart 弃置,下次 tick 重新建单。
  // -------------------------------------------------------------------------

  const recoveredCount = await (async () => {
    const store = await readStore()
    const stale = Object.values(store.tasks).filter((t) => t.status === 'running')
    let recovered = 0
    for (const snapshot of stale) {
      const updated = await mutate((doc) => {
        const t = doc.tasks[snapshot.id]
        // 事务内复核仍 running(与 tick 并发时可能已被推进)
        if (!t || t.status !== 'running') return undefined
        t.status = 'pending'
        t.retryAt = null
        t.updatedAt = new Date().toISOString()
        return copyJson(t, PLAIN) as QueuedTask
      })
      if (updated) {
        recovered += 1
        append({ time: updated.updatedAt, kind: 'task.updated', task: updated })
      }
    }
    return recovered
  })()

  // -------------------------------------------------------------------------
  // 工具(模型自助管理任务;与旧版同面)
  // -------------------------------------------------------------------------

  const taskCreateTool = defineTool({
    name: 'task_create',
    description: '创建持久化任务:cron 周期 / once 单次 / 无 schedule 手动任务;任务跨重启存活',
    parameters: Type.Object({
      title: Type.String({ description: '任务标题' }),
      instructions: Type.String({ description: '任务指令(执行器收到的工作说明)' }),
      schedule: Type.Optional(
        Type.Object({
          kind: Type.Union([Type.Literal('once'), Type.Literal('cron')]),
          at: Type.Optional(Type.String({ description: 'once 触发时刻(ISO);缺省立即' })),
          cron: Type.Optional(Type.String({ description: 'cron 表达式(分 时 日 月 周)' })),
          timezone: Type.Optional(Type.String()),
        }),
      ),
      maxAttempts: Type.Optional(Type.Number({ description: '单轮内最大尝试次数' })),
      maxRuns: Type.Optional(Type.Number({ description: '最大运行次数;0 不限' })),
      assignee: Type.Optional(Type.String({ description: '认领人(空 = 可认领)' })),
      claimState: Type.Optional(
        Type.Union([Type.Literal('open'), Type.Literal('claimed'), Type.Literal('done')]),
      ),
      claimCriteria: Type.Optional(Type.String({ description: '认领/完成判定条件(自由文本,宿主解释)' })),
    }),
    async execute(args) {
      const task = await createTask({
        title: args.title,
        instructions: args.instructions,
        schedule: args.schedule,
        maxAttempts: args.maxAttempts,
        maxRuns: args.maxRuns,
        assignee: args.assignee,
        claimState: args.claimState,
        claimCriteria: args.claimCriteria,
        createdBy: 'agent',
      })
      return { output: [{ type: 'text', text: `已创建:${taskSummary(task)}` }] }
    },
  })

  const taskListTool = defineTool({
    name: 'task_list',
    description: '列出全部任务(id/标题/状态/运行计数/下次调度/认领);可按 claimState 过滤',
    parameters: Type.Object({
      claimState: Type.Optional(
        Type.Union([Type.Literal('open'), Type.Literal('claimed'), Type.Literal('done')]),
      ),
    }),
    async execute(args) {
      const all = (await listTasks()).filter((t) => !args.claimState || t.claimState === args.claimState)
      if (all.length === 0) return { output: [{ type: 'text', text: '(无任务)' }] }
      return { output: [{ type: 'text', text: all.map(taskSummary).join('\n') }] }
    },
  })

  const taskCancelTool = defineTool({
    name: 'task_cancel',
    description: '取消任务(pending/failed/quarantined → cancelled;执行中不可取消)',
    parameters: Type.Object({ id: Type.String() }),
    async execute(args) {
      const task = await cancelTask(args.id)
      return { output: [{ type: 'text', text: `已取消:${taskSummary(task)}` }] }
    },
  })

  const taskRunTool = defineTool({
    name: 'task_run',
    description: '手动立即执行任务(trigger=manual);允许对 failed/quarantined 手动重试',
    parameters: Type.Object({ id: Type.String() }),
    async execute(args) {
      const run = await runNowInternal(args.id, new Date())
      const text = [
        `run=${run.runId} trigger=${run.trigger} status=${run.status}`,
        run.error ? `error=${run.error}` : '',
        run.outputSummary ? `output=${run.outputSummary}` : '',
      ]
        .filter(Boolean)
        .join(' ')
      return { output: [{ type: 'text', text }] }
    },
  })

  const taskClaimTool = defineTool({
    name: 'task_claim',
    description: '认领任务(协作元数据,不改执行语义):open/未启用 → claimed;同 assignee 幂等,他人已认领报错',
    parameters: Type.Object({
      id: Type.String(),
      assignee: Type.Optional(Type.String({ description: '认领人标识;缺省 "agent"' })),
    }),
    async execute(args) {
      const task = await claimTask(args.id, args.assignee ?? 'agent')
      return { output: [{ type: 'text', text: `已认领:${taskSummary(task)}` }] }
    },
  })

  let timer: ReturnType<typeof setInterval> | undefined

  const service: NativeTaskQueueService = {
    recoveredCount,
    extension: defineExtension({
      name: 'task-queue-native',
      tools: [taskCreateTool, taskListTool, taskCancelTool, taskRunTool, taskClaimTool],
      // 官方契约:任务定义按 kind 名从已安装 extension.tasks 解析;不注册则建单后一直「等定义」,waitForTask 永不返回
      tasks: [governedRunTask],
    }),
    create: createTask,
    list: listTasks,
    get: getTask,
    cancel: cancelTask,
    claim: claimTask,
    runNow: (id) => runNowInternal(id, new Date()),
    async tick(nowInput?: Date): Promise<TaskRun[]> {
      const now = nowInput ?? new Date()
      const started: TaskRun[] = []
      // 逐个执行避免并发写(顺序保证)
      for (let guard = 0; guard < 1000; guard++) {
        const store = await readStore()
        const due = pickDue(store, now)
        if (!due) break
        // 重试到期(retryAt)不算新调度轮;调度到期(nextRunAt)不晚于进程启动 → catchup 补跑
        // (含 == :重启恢复场景 nextRunAt 常与启动时刻同毫秒,严格 < 会误判 schedule)
        const trigger: RunTrigger =
          due.retryAt !== null
            ? 'schedule'
            : due.nextRunAt !== null && Date.parse(due.nextRunAt) <= recoveredAt.getTime()
              ? 'catchup'
              : 'schedule'
        started.push(await executeRun(due.id, trigger, now))
      }
      return started
    },
    start(intervalMsInput?: number): void {
      const ms = intervalMsInput ?? opts.intervalMs ?? 30_000
      if (ms <= 0) return
      service.stop()
      timer = setInterval(() => {
        void service.tick().catch(() => {})
      }, ms)
      timer.unref?.()
    },
    stop(): void {
      if (timer) {
        clearInterval(timer)
        timer = undefined
      }
    },
    runs: (limit = 50) => runBuffer.slice(-limit).reverse(),
  }

  return service
}
