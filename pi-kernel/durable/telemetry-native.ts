// durable/telemetry-native.ts — telemetry 最小 opt-in 契约(官方 pi-durable 原语版,SAW v2 迁移)。
// 真相源 = defineDoc session 单例(ar.telemetry.events);track/count/snapshot 经 harness 事务读写。
// 缺省关闭(opt-in,隐私优先);data 序列化为 JSON 字符串落 Doc(避开 JsonObject 对 unknown 的约束)。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

type StoredEvent = {
  name: string
  at: string
  /** JSON 序列化的事件数据(避开 JsonObject 对 Record<string,unknown> 的约束) */
  data?: string
}

type TelemetryStoreState = {
  events: StoredEvent[]
}

function initialStore(): TelemetryStoreState {
  return { events: [] }
}

export const TelemetryStoreDoc = defineDoc<TelemetryStoreState>({
  kind: 'ar.telemetry.events',
  version: 1,
  scope: 'session',
  initial: initialStore,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.telemetry.events: 无法迁移版本 ${fromVersion}`)
    return value as TelemetryStoreState
  },
})

export interface NativeTelemetryService {
  readonly extension: Extension
  track(name: string, data?: Record<string, unknown>): Promise<void>
  count(): Promise<number>
  snapshot(): Promise<StoredEvent[]>
}

export function createNativeTelemetry(
  harness: Harness,
  opts?: { enabled?: boolean; emit?: (event: { name: string; at: string; data?: Record<string, unknown> }) => void },
): NativeTelemetryService {
  const context: Context = BACKGROUND_CONTEXT
  const enabled = opts?.enabled === true
  const emit = opts?.emit

  function mutate<T>(change: (store: TelemetryStoreState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(TelemetryStoreDoc)
      return change(doc)
    }, context)
  }

  async function readStore(): Promise<TelemetryStoreState> {
    const snapshot = await harness.snapshot(TelemetryStoreDoc, context)
    return snapshot ?? initialStore()
  }

  async function track(name: string, data?: Record<string, unknown>): Promise<void> {
    if (!enabled) return
    const at = new Date().toISOString()
    await mutate((store) => {
      store.events.push({ name, at, ...(data ? { data: JSON.stringify(data) } : {}) })
    })
    try {
      emit?.({ name, at, ...(data ? { data } : {}) })
    } catch {
      // 上报失败不阻断业务
    }
  }

  async function count(): Promise<number> {
    const store = await readStore()
    return store.events.length
  }

  async function snapshot(): Promise<StoredEvent[]> {
    const store = await readStore()
    return [...store.events]
  }

  const listTool = defineTool({
    name: 'telemetry_list',
    description: '查看本地缓冲的 telemetry 事件(opt-in)',
    parameters: Type.Object({}),
    async execute() {
      const store = await readStore()
      const text = store.events.length ? store.events.map((e) => `- ${e.at} ${e.name}${e.data ? ` ${e.data}` : ''}`).join('\n') : '(无事件)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'telemetry', tools: [listTool] })

  return { extension, track, count, snapshot }
}

export type { StoredEvent }
