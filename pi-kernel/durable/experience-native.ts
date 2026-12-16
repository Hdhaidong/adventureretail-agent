// durable/experience-native.ts — 自进化经验积累(官方 pi-durable 原语版,SAW v2 迁移)。
// 真相源 = defineDoc session 单例(ar.experience.store);record/recall/evolve 经 harness 事务读写。
// 与旧 kernel/core/experience.ts 并行(M2 收口前旧模块保留):类型与打分复用旧模块,持久化换成官方 Doc。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'
import { injectExperiences, scoreEntry, type ExperienceEntry } from '../kernel/core/experience.ts'

type ExperienceStoreState = {
  seq: number
  entries: ExperienceEntry[]
}

function initialStore(): ExperienceStoreState {
  return { seq: 0, entries: [] }
}

export const ExperienceStoreDoc = defineDoc<ExperienceStoreState>({
  kind: 'ar.experience.store',
  version: 1,
  scope: 'session',
  initial: initialStore,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.experience.store: 无法迁移版本 ${fromVersion}`)
    return value as ExperienceStoreState
  },
})

export interface NativeExperienceService {
  readonly extension: Extension
  record(input: { task: string; approach: string; result: 'ok' | 'failed'; lesson: string; tags?: string[] }): Promise<ExperienceEntry>
  recall(query: string, limit?: number): Promise<Array<{ entry: ExperienceEntry; score: number }>>
  evolve(task: string): Promise<{ matched: number; okCount: number; bestPractice: string }>
}

export function createNativeExperience(harness: Harness): NativeExperienceService {
  const context: Context = BACKGROUND_CONTEXT

  function mutate<T>(change: (store: ExperienceStoreState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(ExperienceStoreDoc)
      return change(doc)
    }, context)
  }

  async function readStore(): Promise<ExperienceStoreState> {
    const snapshot = await harness.snapshot(ExperienceStoreDoc, context)
    return snapshot ?? initialStore()
  }

  async function record(input: Parameters<NativeExperienceService['record']>[0]): Promise<ExperienceEntry> {
    return mutate((store) => {
      const entry: ExperienceEntry = {
        id: `exp-${++store.seq}`,
        task: input.task,
        approach: input.approach,
        result: input.result,
        lesson: input.lesson,
        tags: input.tags ?? [],
        at: new Date().toISOString(),
      }
      store.entries.push(entry)
      return entry
    })
  }

  async function recall(query: string, limit = 3): Promise<Array<{ entry: ExperienceEntry; score: number }>> {
    const store = await readStore()
    return store.entries
      .map((entry) => ({ entry, score: scoreEntry(query, entry) }))
      .filter((e) => e.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
  }

  async function evolve(task: string): Promise<{ matched: number; okCount: number; bestPractice: string }> {
    const recalled = await recall(task, 50)
    const oks = recalled.filter((e) => e.entry.result === 'ok')
    const lessons = [...new Set(oks.map((e) => e.entry.lesson).filter((l) => l.length > 0))]
    return {
      matched: recalled.length,
      okCount: oks.length,
      bestPractice: lessons.length === 0 ? '(暂无成功经验)' : lessons.join('；'),
    }
  }

  const recallTool = defineTool({
    name: 'experience_recall',
    description: '召回相似历史经验(自进化:检索过去任务的成功方案/教训)',
    parameters: Type.Object({ query: Type.String(), limit: Type.Optional(Type.Number()) }),
    async execute(args) {
      const recalled = await recall(args.query, args.limit ?? 3)
      if (recalled.length === 0) return { output: [{ type: 'text', text: '(无相关历史经验)' }] }
      const text = recalled.map((r) => `- [${r.entry.result}] ${r.entry.task} → ${r.entry.lesson || r.entry.approach}`).join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'experience', tools: [recallTool] })

  return { extension, record, recall, evolve }
}

export { injectExperiences }
export type { ExperienceEntry }
