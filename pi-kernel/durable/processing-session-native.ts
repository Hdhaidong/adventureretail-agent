// durable/processing-session-native.ts — 知识库会话化加工(官方 pi-durable 原语版,SAW v2 迁移)。
// 真相源 = defineDoc session 单例(ar.processing.sessions,会话加工结果);process 跑注入的 stage 管线后落 Doc。
// stage 逻辑复用旧 kernel/core/processing-session.ts(纯计算,无需迁移);结果持久化换成官方 Doc。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'
import type { KnowledgeDoc, ProcessingSessionResult, ProcessingStage } from '../kernel/core/processing-session.ts'

type SessionStoreState = {
  results: Record<string, ProcessingSessionResult>
}

function initialStore(): SessionStoreState {
  return { results: {} }
}

export const ProcessingSessionStoreDoc = defineDoc<SessionStoreState>({
  kind: 'ar.processing.sessions',
  version: 1,
  scope: 'session',
  initial: initialStore,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.processing.sessions: 无法迁移版本 ${fromVersion}`)
    return value as SessionStoreState
  },
})

export interface NativeProcessingSessionService {
  readonly extension: Extension
  process(doc: KnowledgeDoc): Promise<ProcessingSessionResult>
  result(sessionId: string): Promise<ProcessingSessionResult | undefined>
}

export function createNativeProcessingSession(harness: Harness, opts: { stages: ProcessingStage[] }): NativeProcessingSessionService {
  const context: Context = BACKGROUND_CONTEXT
  const stages = opts.stages

  function mutate<T>(change: (store: SessionStoreState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(ProcessingSessionStoreDoc)
      return change(doc)
    }, context)
  }

  async function readStore(): Promise<SessionStoreState> {
    const snapshot = await harness.snapshot(ProcessingSessionStoreDoc, context)
    return snapshot ?? initialStore()
  }

  async function process(doc: KnowledgeDoc): Promise<ProcessingSessionResult> {
    const sessionId = `ps-${crypto.randomUUID().slice(0, 8)}`
    const traversed: string[] = []
    const ctx: Record<string, unknown> = {}
    let output = doc.content
    let result: ProcessingSessionResult
    try {
      for (const stage of stages) {
        output = await stage.run({ id: doc.id, content: output }, ctx)
        traversed.push(stage.name)
      }
      result = { sessionId, docId: doc.id, output, stages: traversed, status: 'done' }
    } catch (error) {
      result = { sessionId, docId: doc.id, output, stages: traversed, status: 'error', error: error instanceof Error ? error.message : String(error) }
    }
    await mutate((store) => {
      store.results[sessionId] = result
    })
    return result
  }

  async function result(sessionId: string): Promise<ProcessingSessionResult | undefined> {
    const store = await readStore()
    return store.results[sessionId]
  }

  const listTool = defineTool({
    name: 'processing_list',
    description: '查看会话化加工结果(知识库 processing-session 管线产出)',
    parameters: Type.Object({}),
    async execute() {
      const store = await readStore()
      const keys = Object.keys(store.results)
      const text = keys.length ? keys.map((k) => `${k} [${store.results[k]!.status}] ${store.results[k]!.docId}`).join('\n') : '(无加工结果)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'processing-session', tools: [listTool] })

  return { extension, process, result }
}

export type { KnowledgeDoc, ProcessingSessionResult, ProcessingStage }
