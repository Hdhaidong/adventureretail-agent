// durable/task-queue.ts — 持久化任务队列(AutoManus L3 Distilling 对齐,吸收 OpenWorker 实证字段)。
// 设计决策(源自 REA 调研):
//   - 事件流 append-only 落 tasks.jsonl(task.created/task.updated/run.started/run.finished/task.removed),
//     重启回读重建状态;半行(并发写入)跳过不阻断启动(对齐 DataBus 容错模式)。
//   - 状态机: pending → running → done|failed|quarantined;pending → cancelled。
//   - 三触发(对齐 OpenWorker run.trigger 实证): schedule(cron/once 到期)/catchup(重启后补跑已错过的
//     调度,next_run 已过不丢弃)/manual(手动 runNow)。
//   - 失败隔离(对齐 OpenWorker 连续错误隔离 + unrouted 隔离语义):
//     attempts 在单轮调度内递增,失败 → pending + retryAt 重试;attempts 耗尽 → failStreak+1 并分流:
//     cron 回 pending 重排下一轮(连续轮全败才隔离),once/手动 → failed 供手动重试;
//     连续 failStreak ≥ quarantineAfterRounds 轮全败 → quarantined;执行器返回 denied(审批拒绝类)
//     → 直接 quarantined 不重试;cron 永不匹配 → quarantined(配置无效隔离)。
//   - 崩溃恢复: 回读发现 run.started 无对应 finished 的任务 → 置回 pending,attempts 不计(重启不是失败);
//     隔离运行会话命名 __task__/<id>/__run__/<runId>(对齐 OpenWorker 隔离前缀)。
//   - 工具: task_create/task_list/task_cancel/task_run/task_claim(模型可自助管理任务)。
//   - 协作扩展(PK-8,对齐 OpenWorker team_items 认领语义): assignee/claimState/claimCriteria/createdBy
//     四个全可选字段;claim() 驱动 open→claimed 落 task.claimed 事件;执行成功联动 claimed→done;
//     认领纯属协作元数据,不改变 pending/running 执行状态机;缺省字段即旧行为(零破坏)。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'quarantined' | 'cancelled'
export type RunTrigger = 'schedule' | 'catchup' | 'manual'
export type RunStatus = 'ok' | 'error' | 'denied'
/** 协作认领状态(PK-8,对齐 OpenWorker team_settings.claims) */
export type ClaimState = 'open' | 'claimed' | 'done'
/** 任务创建者身份(PK-8,对齐 OpenWorker team_items.creator;区分宿主创建 vs AI 生成) */
export type TaskCreator = 'host' | 'agent' | 'claim'

export interface TaskSchedule {
  /** once=单次(到期跑一次);cron=周期(每次成功后重排) */
  kind: 'once' | 'cron'
  /** kind=once 的触发时刻(ISO);缺省 = 创建即到期 */
  at?: string
  /** kind=cron 的表达式:5 字段(分 时 日 月 周),支持 * / n a-b a,b,c */
  cron?: string
  /** 记录用(对齐 OpenWorker 字段);执行按宿主本地时区 */
  timezone?: string
}

export interface QueuedTask {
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
  /** 会话绑定策略(P1-⑥ 对齐 OpenWorker same/new-session):same=复用任务级持久会话;new=每轮新会话(缺省) */
  sessionBinding?: 'same' | 'new'
  /** 临时提权(P1-⑥ 对齐 withUnattendedSessionModes):执行期切 act 免审,结束由执行器 finally 还原 */
  elevate?: boolean
  /** 认领人:空 = 未分配(可认领);填 = 已认领(对齐 OpenWorker team_items.assignee) */
  assignee?: string
  /** 协作状态;缺省 = 未启用协作(对齐 team_settings.claims) */
  claimState?: ClaimState
  /** 认领/完成判定条件(对齐 team_items.criteria;自由文本,由宿主解释,底座不做业务判定) */
  claimCriteria?: string
  /** 创建者身份(对齐 team_items.creator) */
  createdBy?: TaskCreator
}

export interface TaskRun {
  runId: string
  taskId: string
  trigger: RunTrigger
  startedAt: string
  finishedAt: string | null
  status: RunStatus | null
  error?: string
  outputSummary?: string
}

export interface TaskRunResult {
  status: RunStatus
  output?: string
  error?: string
}

/** P1-⑥ 会话绑定：same=任务级持久会话（跨 run 复用）；new=每轮隔离会话（缺省，对齐 __task__/<id>/__run__/<runId>） */
export function taskRunSessionId(task: QueuedTask, run: TaskRun): string {
  return task.sessionBinding === 'same' ? `__task__/${task.id}/__session__` : `__task__/${task.id}/__run__/${run.runId}`
}

/** P1-⑥ 临时提权：elevate=true 时切 act 免审，否则维持 base（执行器 finally 还原 base） */
export function resolveElevatedMode(base: 'observe' | 'draft' | 'act', elevate?: boolean): 'observe' | 'draft' | 'act' {
  return elevate ? 'act' : base
}

/** 执行器:任务到期时被调用;抛异常按 error 处理,返回 denied 则隔离不重试 */
export type TaskExecutor = (task: QueuedTask, run: TaskRun) => Promise<TaskRunResult> | TaskRunResult

export interface TaskQueueOptions {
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
  /** 事件回调:每次事件落盘后触发(异常不阻断队列;可用于 DataBus 发布/SSE 广播) */
  onEvent?: (event: TaskQueueEvent) => void
}

export interface TaskQueueService {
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
    sessionBinding?: 'same' | 'new'
    elevate?: boolean
    assignee?: string
    claimState?: ClaimState
    claimCriteria?: string
    createdBy?: TaskCreator
  }): QueuedTask
  list(): QueuedTask[]
  get(id: string): QueuedTask | undefined
  cancel(id: string): QueuedTask
  /** 认领任务(协作元数据,不改执行语义): open/未启用 → claimed,写 assignee,落 task.claimed 事件;同 assignee 幂等 */
  claim(id: string, assignee: string): QueuedTask
  /** 手动立即执行(trigger=manual);允许对 quarantined/failed 手动重试 */
  runNow(id: string): Promise<TaskRun>
  /** 调度检查:执行所有到期任务;now 可注入(测试用);返回本次触发的运行 */
  tick(now?: Date): Promise<TaskRun[]>
  /** 启动自动轮询;intervalMs 覆盖构造参数 */
  start(intervalMs?: number): void
  stop(): void
  /** 最近运行记录(新 → 旧) */
  runs(limit?: number): TaskRun[]
  /** 启动回读时的崩溃恢复任务数(诊断用) */
  readonly recoveredCount: number
}

// ---------------------------------------------------------------------------
// cron 最小匹配器(5 字段:分 时 日 月 周;不引第三方依赖)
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

// ---------------------------------------------------------------------------
// 事件流(tasks.jsonl append-only)
// ---------------------------------------------------------------------------

export type TaskQueueEvent =
  | { time: string; kind: 'task.created'; task: QueuedTask }
  | { time: string; kind: 'task.updated'; task: QueuedTask }
  | { time: string; kind: 'task.removed'; id: string }
  | { time: string; kind: 'task.claimed'; task: QueuedTask }
  | { time: string; kind: 'run.started'; run: TaskRun }
  | { time: string; kind: 'run.finished'; run: TaskRun }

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
// 主闭包
// ---------------------------------------------------------------------------

export function createTaskQueue(opts: TaskQueueOptions): TaskQueueService {
  const file = join(opts.stateDir, 'tasks.jsonl').replaceAll('\\', '/')
  const retryDelayMs = opts.retryDelayMs ?? 60_000
  const defaultMaxAttempts = opts.maxAttempts ?? 3
  const defaultQuarantineRounds = opts.quarantineAfterRounds ?? 3
  const runBufferLimit = opts.runBufferLimit ?? 500

  const tasks = new Map<string, QueuedTask>()
  const runBuffer: TaskRun[] = []
  let taskSeq = 0
  let runSeq = 0
  /** 进程启动时刻:tick 时 nextRunAt 早于此 → catchup(重启补跑) */
  const recoveredAt = new Date()

  function append(event: TaskQueueEvent): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存状态(对齐 DataBus 容错)
    }
    try {
      opts.onEvent?.(event)
    } catch {
      // 回调异常不阻断队列(落盘成功即生效,通知失败仅丢失一次事件)
    }
  }

  function persist(task: QueuedTask, kind: 'task.created' | 'task.updated'): void {
    task.updatedAt = new Date().toISOString()
    append({ time: task.updatedAt, kind, task })
  }

  /** 回读事件流重建状态;返回崩溃恢复(unfinished run)的任务数 */
  function replay(): number {
    if (!existsSync(file)) return 0
    let recovered = 0
    const openRuns = new Map<string, TaskRun>() // runId → 未完成运行
    let lines: string[]
    try {
      lines = readFileSync(file, 'utf8').split('\n')
    } catch {
      return 0
    }
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      let event: TaskQueueEvent
      try {
        event = JSON.parse(trimmed) as TaskQueueEvent
      } catch {
        continue // 半行:跳过
      }
      if (event.kind === 'task.created' || event.kind === 'task.updated' || event.kind === 'task.claimed') {
        tasks.set(event.task.id, event.task)
        const seq = Number(event.task.id.slice(2))
        if (Number.isInteger(seq) && seq > taskSeq) taskSeq = seq
      } else if (event.kind === 'task.removed') {
        tasks.delete(event.id)
      } else if (event.kind === 'run.started') {
        openRuns.set(event.run.runId, event.run)
        runBuffer.push(event.run)
        const seq = Number(event.run.runId.slice(2))
        if (Number.isInteger(seq) && seq > runSeq) runSeq = seq
      } else if (event.kind === 'run.finished') {
        openRuns.delete(event.run.runId)
        // 覆盖缓冲中对应的 started 条目(保序:替换原位置)
        const idx = runBuffer.findIndex((r) => r.runId === event.run.runId)
        if (idx >= 0) runBuffer[idx] = event.run
        else runBuffer.push(event.run)
      }
    }
    while (runBuffer.length > runBufferLimit) runBuffer.shift()
    // 崩溃恢复:有 started 无 finished 的运行 → 任务回 pending,attempts 不计(重启不是失败);
    // 恢复落盘 task.updated(幂等:再次重启回读仍是 pending,不再触发恢复)
    if (openRuns.size > 0) {
      const time = new Date().toISOString()
      for (const run of openRuns.values()) {
        const task = tasks.get(run.taskId)
        if (!task) continue
        // 仅恢复仍处 running 的任务:后续事件已推进状态(done/failed/…)说明该中断运行
        // 已被补跑或手动处理取代,再置 pending 会推翻已有结果(恢复幂等)
        if (task.status !== 'running') continue
        recovered++
        task.status = 'pending'
        task.retryAt = null
        task.updatedAt = time
        append({ time, kind: 'task.updated', task })
      }
    }
    return recovered
  }

  const recoveredCount = replay()

  /** 计算调度时刻 */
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

  function dueTasks(now: Date): QueuedTask[] {
    const nowMs = now.getTime()
    return [...tasks.values()].filter((t) => {
      if (t.status !== 'pending') return false
      const at = t.retryAt ?? t.nextRunAt
      if (!at) return false
      return Date.parse(at) <= nowMs
    })
  }

  /** 执行单次运行并落盘 */
  async function executeRun(task: QueuedTask, trigger: RunTrigger, now: Date): Promise<TaskRun> {
    const run: TaskRun = {
      runId: `r-${++runSeq}`,
      taskId: task.id,
      trigger,
      startedAt: now.toISOString(),
      finishedAt: null,
      status: null,
    }
    task.status = 'running'
    task.retryAt = null
    task.runCount++
    persist(task, 'task.updated')
    append({ time: run.startedAt, kind: 'run.started', run })
    runBuffer.push(run)
    while (runBuffer.length > runBufferLimit) runBuffer.shift()

    const executor = opts.executor ?? (() => ({ status: 'ok' as const, output: '(未配置执行器,空跑)' }))
    let result: TaskRunResult
    try {
      result = await executor(task, run)
    } catch (error) {
      result = { status: 'error', error: String(error) }
    }

    run.finishedAt = new Date().toISOString()
    run.status = result.status
    if (result.error) run.error = result.error
    if (result.output) run.outputSummary = result.output.slice(0, 200)
    append({ time: run.finishedAt, kind: 'run.finished', run })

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
      task.attempts++
      task.lastError = result.error ?? '执行失败'
      if (task.attempts < task.maxAttempts) {
        task.status = 'pending'
        task.retryAt = new Date(now.getTime() + retryDelayMs).toISOString()
      } else {
        task.failStreak++
        if (task.failStreak >= task.quarantineAfterRounds) {
          task.status = 'quarantined'
          task.nextRunAt = null
        } else if (task.schedule?.kind === 'cron') {
          // cron:一轮耗尽未达隔离阈值 → 回 pending 重排,下一轮继续(轮间失败记账靠 failStreak;
          // failed 不会被 dueTasks 选中,置 failed 会让任务永远进不了下一轮)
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
    persist(task, 'task.updated')
    return run
  }

  // -------------------------------------------------------------------------
  // 工具(模型自助管理任务)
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
      const task = createTask({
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
      const all = listTasks().filter((t) => !args.claimState || t.claimState === args.claimState)
      if (all.length === 0) return { output: [{ type: 'text', text: '(无任务)' }] }
      return { output: [{ type: 'text', text: all.map(taskSummary).join('\n') }] }
    },
  })

  const taskCancelTool = defineTool({
    name: 'task_cancel',
    description: '取消任务(pending/failed/quarantined → cancelled;执行中不可取消)',
    parameters: Type.Object({ id: Type.String() }),
    async execute(args) {
      const task = cancelTask(args.id)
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
      const task = claimTask(args.id, args.assignee ?? 'agent')
      return { output: [{ type: 'text', text: `已认领:${taskSummary(task)}` }] }
    },
  })

  // -------------------------------------------------------------------------
  // 服务方法
  // -------------------------------------------------------------------------

  function createTask(input: {
    title: string
    instructions: string
    schedule?: TaskSchedule
    maxAttempts?: number
    maxRuns?: number
    quarantineAfterRounds?: number
    alwaysAllowedTools?: string[]
    notifyOnCompletion?: boolean
    sessionBinding?: 'same' | 'new'
    elevate?: boolean
    assignee?: string
    claimState?: ClaimState
    claimCriteria?: string
    createdBy?: TaskCreator
  }): QueuedTask {
    const now = new Date()
    const task: QueuedTask = {
      id: `t-${++taskSeq}`,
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
      ...(input.sessionBinding !== undefined ? { sessionBinding: input.sessionBinding } : {}),
      ...(input.elevate !== undefined ? { elevate: input.elevate } : {}),
      ...(input.assignee !== undefined ? { assignee: input.assignee } : {}),
      ...(input.claimState !== undefined ? { claimState: input.claimState } : {}),
      ...(input.claimCriteria !== undefined ? { claimCriteria: input.claimCriteria } : {}),
      ...(input.createdBy !== undefined ? { createdBy: input.createdBy } : {}),
    }
    scheduleNext(task, now)
    // cron 无效:创建即隔离
    tasks.set(task.id, task)
    persist(task, 'task.created')
    return task
  }

  function listTasks(): QueuedTask[] {
    return [...tasks.values()].sort((a, b) => a.id.localeCompare(b.id))
  }

  function cancelTask(id: string): QueuedTask {
    const task = tasks.get(id)
    if (!task) throw new Error(`任务不存在:${id}`)
    if (task.status === 'running') throw new Error(`任务执行中,不可取消:${id}`)
    if (task.status === 'done' || task.status === 'cancelled') return task
    task.status = 'cancelled'
    task.nextRunAt = null
    task.retryAt = null
    persist(task, 'task.updated')
    return task
  }

  /**
   * 认领任务(PK-8 协作元数据,不改执行语义):
   * open/未启用 → claimed,写 assignee,落 task.claimed 事件;
   * 同 assignee 重复认领幂等;他人已认领/认领已完成 → 抛错。
   * 「谁有权认领」属业务规则,归宿主配置,底座不内置。
   */
  function claimTask(id: string, assignee: string): QueuedTask {
    const task = tasks.get(id)
    if (!task) throw new Error(`任务不存在:${id}`)
    if (task.claimState === 'claimed' && task.assignee && task.assignee !== assignee) {
      throw new Error(`任务已被 ${task.assignee} 认领:${id}`)
    }
    if (task.claimState === 'done') throw new Error(`任务认领已完成:${id}`)
    task.claimState = 'claimed'
    task.assignee = assignee
    task.updatedAt = new Date().toISOString()
    append({ time: task.updatedAt, kind: 'task.claimed', task })
    return task
  }

  async function runNowInternal(id: string, now: Date): Promise<TaskRun> {
    const task = tasks.get(id)
    if (!task) throw new Error(`任务不存在:${id}`)
    if (task.status === 'running') throw new Error(`任务已在执行中:${id}`)
    if (task.status === 'done') throw new Error(`任务已完成:${id}`)
    if (task.status === 'cancelled') throw new Error(`任务已取消:${id}`)
    // 手动重试 failed/quarantined:清失败记账,给一次全新机会
    if (task.status === 'failed' || task.status === 'quarantined') {
      task.status = 'pending'
      task.attempts = 0
      task.failStreak = 0
    }
    return executeRun(task, 'manual', now)
  }

  let timer: ReturnType<typeof setInterval> | undefined

  const service: TaskQueueService = {
    recoveredCount: recoveredCount,
    extension: defineExtension({
      name: 'task-queue',
      tools: [taskCreateTool, taskListTool, taskCancelTool, taskRunTool, taskClaimTool],
    }),
    create: createTask,
    list: listTasks,
    get: (id) => tasks.get(id),
    cancel: cancelTask,
    claim: claimTask,
    runNow: (id) => runNowInternal(id, new Date()),
    async tick(nowInput?: Date): Promise<TaskRun[]> {
      const now = nowInput ?? new Date()
      const started: TaskRun[] = []
      // 逐个执行避免并发写(顺序保证)
      for (let guard = 0; guard < 1000; guard++) {
        const due = dueTasks(now)[0]
        if (!due) break
        // 重试到期(retryAt)不算新调度轮;调度到期(nextRunAt)不晚于进程启动 → catchup 补跑
        // (含 == :重启恢复场景 nextRunAt 常与启动时刻同毫秒,严格 < 会误判 schedule)
        const trigger: RunTrigger =
          due.retryAt !== null
            ? 'schedule'
            : due.nextRunAt !== null && Date.parse(due.nextRunAt) <= recoveredAt.getTime()
              ? 'catchup'
              : 'schedule'
        started.push(await executeRun(due, trigger, now))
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
