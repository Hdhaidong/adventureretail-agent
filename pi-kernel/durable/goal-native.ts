// durable/goal-native.ts — Goal 层(对标 DeepSeek Harness 的 goal 系统,体感实证后重建)。
// 语义:
//   - objective + maxRounds:长任务目标,自动续跑轮次有上限(防失控);
//   - advance():每续跑一轮 +1;shouldContinue() 判定是否继续(active 且轮次未尽);
//   - blocked 策略:同一阻塞条件须持续 ≥ minBlockedRounds 轮才允许标记 blocked(防轻易放弃);
//   - pause/resume/complete;真相源 = defineDoc(重启不丢)。
// 零业务:objective 内容自由,本层只做轮次状态机与策略裁决。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

export type GoalStatus = 'active' | 'paused' | 'complete' | 'blocked'

export type GoalRecord = {
  id: string
  objective: string
  status: GoalStatus
  roundsStarted: number
  maxRounds: number
  /** 标记 blocked 时的具体条件(持续多轮未变的那个) */
  blockedReason?: string
  createdAt: string
  updatedAt: string
}

type GoalState = {
  seq: number
  goals: Record<string, GoalRecord>
  /** 全局缺省轮次上限(单 goal 可覆盖) */
  defaultMaxRounds: number
  /** blocked 最少持续轮数(策略:同一阻塞条件持续多轮才许放弃) */
  minBlockedRounds: number
}

function initialGoalState(): GoalState {
  return { seq: 0, goals: {}, defaultMaxRounds: 20, minBlockedRounds: 3 }
}

export const GoalDoc = defineDoc<GoalState>({
  kind: 'ar.goal.state',
  version: 1,
  scope: 'session',
  initial: initialGoalState,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.goal.state: 无法迁移版本 ${fromVersion}`)
    return value as GoalState
  },
})

export interface NativeGoalService {
  readonly extension: Extension
  create(objective: string, opts?: { maxRounds?: number }): Promise<GoalRecord>
  get(id: string): Promise<GoalRecord | undefined>
  list(status?: GoalStatus): Promise<GoalRecord[]>
  /** 续跑一轮:+1 并返回是否应继续(active 且未到上限) */
  advance(id: string): Promise<{ goal: GoalRecord; shouldContinue: boolean }>
  complete(id: string): Promise<GoalRecord>
  pause(id: string): Promise<GoalRecord>
  resume(id: string): Promise<GoalRecord>
  /** 标记阻塞:仅当 roundsStarted >= minBlockedRounds 才接受(防轻易放弃) */
  markBlocked(id: string, reason: string): Promise<GoalRecord>
}

export function createNativeGoal(
  harness: Harness,
  opts: { defaultMaxRounds?: number; minBlockedRounds?: number } = {},
): NativeGoalService {
  const context: Context = BACKGROUND_CONTEXT

  function mutate<T>(change: (store: GoalState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(GoalDoc)
      return change(doc)
    }, context)
  }

  async function readStore(): Promise<GoalState> {
    const snapshot = await harness.snapshot(GoalDoc, context)
    return snapshot ?? initialGoalState()
  }

  async function create(objective: string, o?: { maxRounds?: number }): Promise<GoalRecord> {
    if (!objective.trim()) throw new Error('objective 不能为空')
    return mutate((store) => {
      const id = `goal-${++store.seq}`
      const goal: GoalRecord = {
        id,
        objective: objective.trim(),
        status: 'active',
        roundsStarted: 0,
        maxRounds: o?.maxRounds ?? store.defaultMaxRounds,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      store.goals[id] = goal
      return { ...goal }
    })
  }

  async function get(id: string): Promise<GoalRecord | undefined> {
    const store = await readStore()
    const g = store.goals[id]
    return g ? { ...g } : undefined
  }

  async function list(status?: GoalStatus): Promise<GoalRecord[]> {
    const store = await readStore()
    return Object.values(store.goals)
      .filter((g) => !status || g.status === status)
      .map((g) => ({ ...g }))
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  async function advance(id: string): Promise<{ goal: GoalRecord; shouldContinue: boolean }> {
    return mutate((store) => {
      const g = store.goals[id]
      if (!g) throw new Error(`goal 不存在:${id}`)
      if (g.status !== 'active') throw new Error(`goal 非 active(${g.status}),不可续跑:${id}`)
      g.roundsStarted += 1
      g.updatedAt = new Date().toISOString()
      const shouldContinue = g.roundsStarted < g.maxRounds
      return { goal: { ...g }, shouldContinue }
    })
  }

  const statusChange = (from: GoalStatus[], to: GoalStatus, extra?: (g: GoalRecord) => void) =>
    async (id: string): Promise<GoalRecord> =>
      mutate((store) => {
        const g = store.goals[id]
        if (!g) throw new Error(`goal 不存在:${id}`)
        if (!from.includes(g.status)) throw new Error(`goal 状态 ${g.status} 不可 → ${to}:${id}`)
        g.status = to
        extra?.(g)
        g.updatedAt = new Date().toISOString()
        return { ...g }
      })

  const complete = statusChange(['active', 'paused'], 'complete')
  const pause = statusChange(['active'], 'paused')
  const resume = statusChange(['paused'], 'active')

  async function markBlocked(id: string, reason: string): Promise<GoalRecord> {
    if (!reason.trim()) throw new Error('blocked 需要具体阻塞条件(reason)')
    return mutate((store) => {
      const g = store.goals[id]
      if (!g) throw new Error(`goal 不存在:${id}`)
      if (g.status !== 'active') throw new Error(`goal 非 active(${g.status}),不可标记 blocked:${id}`)
      if (g.roundsStarted < store.minBlockedRounds) {
        throw new Error(`阻塞条件尚未持续 ${store.minBlockedRounds} 轮(当前 ${g.roundsStarted}),先继续推进或调整目标:${id}`)
      }
      g.status = 'blocked'
      g.blockedReason = reason.trim()
      g.updatedAt = new Date().toISOString()
      return { ...g }
    })
  }

  const listTool = defineTool({
    name: 'goal_list',
    description: '查看目标(goal:objective/轮次/状态;只读;推进仅宿主)',
    parameters: Type.Object({ status: Type.Optional(Type.String()) }),
    async execute(args) {
      const rows = await list(args.status as GoalStatus | undefined)
      const text = rows.length
        ? rows.map((g) => `- ${g.id} [${g.status}] r=${g.roundsStarted}/${g.maxRounds} ${g.objective}`).join('\n')
        : '(无目标)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'goal', tools: [listTool] })

  return { extension, create, get, list, advance, complete, pause, resume, markBlocked }
}
