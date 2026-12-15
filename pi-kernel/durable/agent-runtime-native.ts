// durable/agent-runtime-native.ts — Agent 运行时(官方 pi-durable 原语版,SAW v2 迁移 Phase 2 第一步)。
// 真相源 = defineDoc session 单例(ar.agent.runtime,运行历史);run 经注入 runner 跑回合后落 Doc。
// ReAct 循环(模型↔工具↔会话)仍在核心 runner(v1 复用 kernel/core/agent-runner),本模块即 durable 装配面:
// agent_list / agent_run 工具 + 运行历史持久化。后续 Phase 3 把 ReAct 循环本体迁进 durable。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'
import type { AgentDefinition } from '../kernel/types.ts'

type AgentRunRecord = {
  agentId: string
  input: string
  text: string
  model: string
  steps: number
  at: string
}

type AgentRuntimeState = {
  runs: AgentRunRecord[]
}

function initialStore(): AgentRuntimeState {
  return { runs: [] }
}

export const AgentRuntimeDoc = defineDoc<AgentRuntimeState>({
  kind: 'ar.agent.runtime',
  version: 1,
  scope: 'session',
  initial: initialStore,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.agent.runtime: 无法迁移版本 ${fromVersion}`)
    return value as AgentRuntimeState
  },
})

/** 核心回合运行器(ReAct 循环,注入;v1 复用 kernel/core/agent-runner) */
export type NativeAgentRunner = (req: { agentId: string; input: string; sessionId?: string }) => Promise<{ text: string; model: string; steps: number; sessionId?: string | null }>

export interface NativeAgentRuntimeOptions {
  agents: AgentDefinition[]
  runner: NativeAgentRunner
}

export interface NativeAgentRuntimeService {
  readonly extension: Extension
  run(agentId: string, input: string, sessionId?: string): Promise<{ text: string; model: string; steps: number; sessionId?: string | null }>
  list(): Array<{ id: string; role?: string }>
  history(limit?: number): Promise<AgentRunRecord[]>
}

export function createNativeAgentRuntime(harness: Harness, opts: NativeAgentRuntimeOptions): NativeAgentRuntimeService {
  const context: Context = BACKGROUND_CONTEXT
  const agents = opts.agents

  function mutate<T>(change: (store: AgentRuntimeState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(AgentRuntimeDoc)
      return change(doc)
    }, context)
  }

  async function readStore(): Promise<AgentRuntimeState> {
    const snapshot = await harness.snapshot(AgentRuntimeDoc, context)
    return snapshot ?? initialStore()
  }

  async function run(agentId: string, input: string, sessionId?: string): Promise<{ text: string; model: string; steps: number; sessionId?: string | null }> {
    const result = await opts.runner({ agentId, input, ...(sessionId ? { sessionId } : {}) })
    await mutate((store) => {
      store.runs.push({ agentId, input, text: result.text, model: result.model, steps: result.steps, at: new Date().toISOString() })
    })
    return result
  }

  async function history(limit = 20): Promise<AgentRunRecord[]> {
    const store = await readStore()
    return store.runs.slice(-limit).reverse()
  }

  function list(): Array<{ id: string; role?: string }> {
    return agents.map((a) => ({ id: a.id, role: a.role }))
  }

  const listTool = defineTool({
    name: 'agent_list',
    description: '列出已注册的 Agent 模板(角色/自治等级)',
    parameters: Type.Object({}),
    async execute() {
      const rows = list()
      const text = rows.length ? rows.map((r) => `- ${r.id}${r.role ? `(${r.role})` : ''}`).join('\n') : '(无 Agent)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const runTool = defineTool({
    name: 'agent_run',
    description: '跑一个 Agent 回合(ReAct 循环)',
    parameters: Type.Object({ agentId: Type.String(), input: Type.String(), sessionId: Type.Optional(Type.String()) }),
    async execute(args) {
      const result = await run(args.agentId, args.input, args.sessionId)
      return { output: [{ type: 'text', text: result.text }] }
    },
  })

  const extension = defineExtension({ name: 'agent-runtime', tools: [listTool, runTool] })

  return { extension, run, list, history }
}

/** 独立追加一条运行历史(供 agent-react 等其他路径复用同一真相源) */
export async function appendAgentRun(harness: Harness, record: Omit<AgentRunRecord, 'at'>): Promise<void> {
  const context: Context = BACKGROUND_CONTEXT
  await harness.commit(async (tx: Tx) => {
    const doc = await tx.doc(AgentRuntimeDoc)
    doc.runs.push({ ...record, at: new Date().toISOString() })
  }, context)
}

export type { AgentRunRecord }
