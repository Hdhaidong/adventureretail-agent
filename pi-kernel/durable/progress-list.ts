// durable/progress-list.ts — 任务拆解 / 清单 / 目标(P1:对齐 OpenWorker todo_write 模型)。
// 实证依据(REA on OpenWorker,证据为 persona 逐字原文,非反编译):
//   personas/builtin/ops.md:38 ——
//   "ALWAYS begin a task that involves tools with todo_write (even a short 2-4 item plan):
//    the Progress panel the user watches is rendered from it. Keep exactly one item
//    in_progress and update statuses as you finish each step."
//   同族:cloud-posture/manifest.md:41、dep-audit/manifest.md:39、security/manifest.md:42。
// 三要素语义:
//   - 任务拆解:一次 todo_write 提交整份待办(tool 调用即「拆解」动作,内容自述);
//   - 清单:三态 pending / in_progress / done,硬红线「至多一个 in_progress」;
//   - 目标:顶层 goal 字段随清单持久化(负面结论:OpenWorker persona 层对 goal/objective
//     零命中,无显式目标概念 —— 本字段为 pi-kernel 自行设计:挂载当前轮次目标,
//     供 Progress 面板标题渲染,不参与任何业务语义)。
// 设计决策:
//   - 全量重写语义:todo_write 一次覆盖整份清单(对齐 OpenWorker 每轮重写 todo_write);
//     事件流 append-only 落 progress.jsonl(progress.written 携带快照),重启取末条重建;
//     半行/坏行/整文件读失败一律跳过不阻断启动(对齐 draft-gate/task-queue 容错范式)。
//   - 底座零业务红线:清单内容与目标全部由调用方(模型/宿主)注入,底座只做校验 + 持久化;
//     与 task-queue 严格区分 —— task-queue 为跨重启定时任务,本模块为轮次内 Progress 清单。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export type ProgressStatus = 'pending' | 'in_progress' | 'done'

export interface ProgressItem {
  /** 序号(1 起,面板渲染用;每次全量重写重新编号) */
  id: number
  content: string
  status: ProgressStatus
}

export interface ProgressSnapshot {
  /** 顶层目标(缺省 = 未声明目标) */
  goal?: string
  todos: ProgressItem[]
  updatedAt: number
}

export interface ProgressListOptions {
  stateDir: string
  /** 事件回调(每次落盘后触发;SSE 桥接用),抛错不影响主流程 */
  onEvent?: (event: ProgressEvent) => void
}

export type ProgressEvent = { time: number; kind: 'progress.written'; snapshot: ProgressSnapshot }

export interface ProgressList {
  /** 任务拆解 + 清单 + 目标:一次提交覆盖整份清单(全量重写语义);校验失败抛错 */
  write(input: { goal?: string; todos: Array<{ content?: string; status?: ProgressStatus }> }): ProgressSnapshot
  /** 当前清单快照(空清单 = todos:[],未声明 goal) */
  read(): ProgressSnapshot
  /** 清空清单(轮次结束;事件流保留) */
  clear(): ProgressSnapshot
  /** 模型工具集(todo_write / todo_list) */
  readonly extension: Extension
}

// ---------------------------------------------------------------------------
// 常量
// ---------------------------------------------------------------------------

const STATUSES = new Set<ProgressStatus>(['pending', 'in_progress', 'done'])
const MARK: Record<ProgressStatus, string> = { pending: '[ ]', in_progress: '[>]', done: '[x]' }

function renderSnapshot(snapshot: ProgressSnapshot): string {
  const head = snapshot.goal ? `目标:${snapshot.goal}` : '目标:(未声明)'
  const lines = snapshot.todos.map((todo) => `${MARK[todo.status]} ${todo.id}. ${todo.content}`)
  return [head, ...lines].join('\n')
}

// ---------------------------------------------------------------------------
// 主闭包
// ---------------------------------------------------------------------------

export function createProgressList(opts: ProgressListOptions): ProgressList {
  const file = join(opts.stateDir, 'progress.jsonl').replaceAll('\\', '/')

  let current: ProgressSnapshot = { todos: [], updatedAt: 0 }

  function append(event: ProgressEvent): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存状态(对齐 draft-gate/task-queue 容错)
    }
  }

  function persist(snapshot: ProgressSnapshot): void {
    const event: ProgressEvent = { time: Date.now(), kind: 'progress.written', snapshot }
    append(event)
    try {
      opts.onEvent?.(event)
    } catch {
      // SSE 桥接失败不阻断主流程(fail open)
    }
  }

  /** 校验并归一化清单:内容非空 + 状态合法 + 至多一个 in_progress(硬红线) */
  function normalize(todos: Array<{ content?: string; status?: ProgressStatus }>): ProgressItem[] {
    const items: ProgressItem[] = []
    let inProgress = 0
    todos.forEach((todo, index) => {
      const content = typeof todo?.content === 'string' ? todo.content.trim() : ''
      if (content.length === 0) throw new Error(`待办第 ${index + 1} 条缺少内容(content 不能为空)`)
      const status = todo.status ?? 'pending'
      if (!STATUSES.has(status)) {
        throw new Error(`待办第 ${index + 1} 条状态非法:${String(todo.status)}(仅 pending/in_progress/done)`)
      }
      if (status === 'in_progress') inProgress++
      items.push({ id: index + 1, content, status })
    })
    if (inProgress > 1) {
      throw new Error(`清单最多一个 in_progress,当前 ${inProgress} 个(对齐 OpenWorker Progress 面板语义)`)
    }
    return items
  }

  function write(input: { goal?: string; todos: Array<{ content?: string; status?: ProgressStatus }> }): ProgressSnapshot {
    const todos = normalize(input.todos ?? [])
    const goal = typeof input.goal === 'string' ? input.goal.trim() : ''
    const snapshot: ProgressSnapshot = {
      ...(goal.length > 0 ? { goal } : {}),
      todos,
      updatedAt: Date.now(),
    }
    current = snapshot
    persist(snapshot)
    return snapshot
  }

  function clear(): ProgressSnapshot {
    const snapshot: ProgressSnapshot = { todos: [], updatedAt: Date.now() }
    current = snapshot
    persist(snapshot)
    return snapshot
  }

  // 重启回读:取末条有效 progress.written 快照;半行/坏行跳过;整文件读失败按空清单启动
  if (existsSync(file)) {
    try {
      const lines = readFileSync(file, 'utf8').split('\n')
      let last: ProgressSnapshot | undefined
      for (const line of lines) {
        if (line.trim().length === 0) continue
        try {
          const event = JSON.parse(line) as ProgressEvent
          if (event?.kind === 'progress.written' && Array.isArray(event.snapshot?.todos)) last = event.snapshot
        } catch {
          // 半行(并发写入)跳过
        }
      }
      if (last) current = last
    } catch {
      // 整文件读失败按空清单启动(不阻断)
    }
  }

  // -------------------------------------------------------------------------
  // 模型工具(P1)
  // -------------------------------------------------------------------------

  const todoWriteTool = defineTool({
    name: 'todo_write',
    description:
      '任务拆解与清单:一次提交本轮目标(goal)与待办清单(todos),覆盖上一版清单。' +
      '三态 pending/in_progress/done,严格至多一个 in_progress;该清单即 Progress 面板渲染源,' +
      '开始涉工具的轮次时先调用,完成一步后再次调用更新状态。',
    parameters: Type.Object({
      goal: Type.Optional(Type.String({ description: '本轮顶层目标(可省略;空串等同未声明)' })),
      todos: Type.Array(
        Type.Object({
          content: Type.String({ description: '待办内容(非空)' }),
          status: Type.Optional(Type.String({ description: 'pending(缺省)/in_progress/done' })),
        }),
        { description: '待办清单(建议 3-6 条;至多一条 in_progress)' },
      ),
    }),
    async execute(args) {
      try {
        const snapshot = write({
          ...(args.goal !== undefined ? { goal: args.goal } : {}),
          todos: (args.todos ?? []).map((todo) => ({
            ...(todo.content !== undefined ? { content: todo.content } : {}),
            ...(todo.status !== undefined ? { status: todo.status as ProgressStatus } : {}),
          })),
        })
        return { output: [{ type: 'text', text: renderSnapshot(snapshot) }] }
      } catch (error) {
        return {
          output: [{ type: 'text', text: `清单校验失败:${error instanceof Error ? error.message : String(error)}` }],
        }
      }
    },
  })

  const todoListTool = defineTool({
    name: 'todo_list',
    description: '查看当前任务清单与目标(Progress 面板同源投影)。',
    parameters: Type.Object({}),
    async execute() {
      const text = current.todos.length === 0 && !current.goal ? '当前无清单(未声明目标)' : renderSnapshot(current)
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({
    name: 'progress-list',
    tools: [todoWriteTool, todoListTool],
  })

  return { write, read: () => current, clear, extension }
}
