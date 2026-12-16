// durable/agent-host-native.ts — Agent 宿主熔断(官方 pi-durable 原语版,SAW v2 迁移)。
// 真相源 = defineDoc session 单例(ar.agent.pause,熔断开关);pause/resume/isPaused 经 harness 事务读写。
// 熔断 = 管理员一键暂停所有 AI 调用(Automunas),跨重启持久。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

type AgentPauseState = {
  paused: boolean
  at: string | null
  by: string | null
}

function initialPause(): AgentPauseState {
  return { paused: false, at: null, by: null }
}

export const AgentPauseDoc = defineDoc<AgentPauseState>({
  kind: 'ar.agent.pause',
  version: 1,
  scope: 'session',
  initial: initialPause,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.agent.pause: 无法迁移版本 ${fromVersion}`)
    return value as AgentPauseState
  },
})

export interface NativeAgentHostService {
  readonly extension: Extension
  isPaused(): Promise<boolean>
  pause(by: string): Promise<void>
  resume(by: string): Promise<void>
}

export function createNativeAgentHost(harness: Harness): NativeAgentHostService {
  const context: Context = BACKGROUND_CONTEXT

  function mutate<T>(change: (store: AgentPauseState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(AgentPauseDoc)
      return change(doc)
    }, context)
  }

  async function readPause(): Promise<AgentPauseState> {
    const snapshot = await harness.snapshot(AgentPauseDoc, context)
    return snapshot ?? initialPause()
  }

  async function isPaused(): Promise<boolean> {
    return (await readPause()).paused
  }

  async function pause(by: string): Promise<void> {
    await mutate((store) => {
      store.paused = true
      store.at = new Date().toISOString()
      store.by = by
    })
  }

  async function resume(by: string): Promise<void> {
    await mutate((store) => {
      store.paused = false
      store.at = new Date().toISOString()
      store.by = by
    })
  }

  const pauseTool = defineTool({
    name: 'agent_pause',
    description: '暂停全部 Agent 模型调用(熔断)',
    parameters: Type.Object({}),
    async execute() {
      await pause('tool:agent_pause')
      return { output: [{ type: 'text', text: '已暂停全部 Agent 模型调用' }] }
    },
  })

  const resumeTool = defineTool({
    name: 'agent_resume',
    description: '解除熔断:恢复 Agent 模型调用',
    parameters: Type.Object({}),
    async execute() {
      await resume('tool:agent_resume')
      return { output: [{ type: 'text', text: '已恢复 Agent 模型调用' }] }
    },
  })

  const extension = defineExtension({ name: 'agent-host', tools: [pauseTool, resumeTool] })

  return { extension, isPaused, pause, resume }
}
