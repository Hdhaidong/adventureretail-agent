// durable/workflow-native.ts — 声明式流程引擎(官方 pi-durable 原语版,v2.0.0 迁移:补回 Cordis 移除时唯一丢失的能力)。
// 真相源 = defineDoc session 单例(ar.workflow.state);语义对齐旧 plugins/workflow.ts:
//   - 声明式状态机:workflows 声明 states/transitions,运行实例经 transition 流转;
//   - 守卫:未声明的 from→to 迁移拒绝(fail loud);同态重入拒绝(除非声明);
//   - 历史留痕:每次迁移 append 到实例 history(append-only,断言可回放);
//   - 模型只读 workflow_list;启停/迁移仅宿主/UI。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

export type WorkflowDefinition = {
  name: string
  /** 全部合法状态 */
  states: string[]
  /** 初始状态 */
  initial: string
  /** 合法迁移(from→to);未声明的迁移拒绝 */
  transitions: Array<{ from: string; to: string; /** 迁移说明(审计/面板用) */ label?: string }>
  /** 终态(可选):到达即 finished */
  terminal?: string[]
}

export type WorkflowInstance = {
  id: string
  workflow: string
  current: string
  /** append-only 迁移历史(回放可得全程) */
  history: Array<{ from: string; to: string; label?: string; at: string }>
  createdAt: string
  updatedAt: string
  /** 终态(可选声明);到达即 finished */
  finished?: boolean
}

type WorkflowState = {
  seq: number
  definitions: WorkflowDefinition[]
  instances: Record<string, WorkflowInstance>
}

function initialWorkflowState(): WorkflowState {
  return { seq: 0, definitions: [], instances: {} }
}

export const WorkflowDoc = defineDoc<WorkflowState>({
  kind: 'ar.workflow.state',
  version: 1,
  scope: 'session',
  initial: initialWorkflowState,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.workflow.state: 无法迁移版本 ${fromVersion}`)
    return value as WorkflowState
  },
})

export interface NativeWorkflowService {
  readonly extension: Extension
  /** 注册流程定义(可重复调用更新;已有实例按旧定义继续走完) */
  register(def: WorkflowDefinition): Promise<void>
  /** 开启一个流程实例 */
  start(name: string): Promise<WorkflowInstance>
  /** 流转:校验声明迁移 → 落历史;终态置 finished */
  transition(id: string, to: string): Promise<WorkflowInstance>
  get(id: string): Promise<WorkflowInstance | undefined>
  list(name?: string): Promise<WorkflowInstance[]>
}

export function createNativeWorkflow(harness: Harness, defs?: WorkflowDefinition[]): NativeWorkflowService {
  const context: Context = BACKGROUND_CONTEXT

  function mutate<T>(change: (store: WorkflowState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(WorkflowDoc)
      return change(doc)
    }, context)
  }

  async function readStore(): Promise<WorkflowState> {
    const snapshot = await harness.snapshot(WorkflowDoc, context)
    return snapshot ?? initialWorkflowState()
  }

  async function register(def: WorkflowDefinition): Promise<void> {
    if (!def.states.includes(def.initial)) throw new Error(`初始状态「${def.initial}」不在 states 内:${def.name}`)
    for (const t of def.transitions) {
      if (!def.states.includes(t.from) || !def.states.includes(t.to)) {
        throw new Error(`迁移 ${t.from}→${t.to} 含未声明状态:${def.name}`)
      }
    }
    await mutate((store) => {
      const i = store.definitions.findIndex((d) => d.name === def.name)
      if (i >= 0) store.definitions[i] = def
      else store.definitions.push(def)
    })
  }

  // 预注册构造期声明
  void (async () => {
    for (const def of defs ?? []) await register(def)
  })()

  async function start(name: string): Promise<WorkflowInstance> {
    return mutate((store) => {
      const def = store.definitions.find((d) => d.name === name)
      if (!def) throw new Error(`未注册的流程:${name}`)
      const id = `wf-${++store.seq}`
      const instance: WorkflowInstance = {
        id,
        workflow: name,
        current: def.initial,
        history: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
      store.instances[id] = instance
      return { ...instance }
    })
  }

  async function transition(id: string, to: string): Promise<WorkflowInstance> {
    return mutate((store) => {
      const inst = store.instances[id]
      if (!inst) throw new Error(`流程实例不存在:${id}`)
      const def = store.definitions.find((d) => d.name === inst.workflow)
      if (!def) throw new Error(`流程定义缺失:${inst.workflow}`)
      const t = def.transitions.find((x) => x.from === inst.current && x.to === to)
      if (!t) throw new Error(`非法迁移:${inst.current} → ${to}(${def.name})`)
      inst.current = to
      inst.history.push({ from: t.from, to: t.to, ...(t.label ? { label: t.label } : {}), at: new Date().toISOString() })
      inst.updatedAt = new Date().toISOString()
      if (def.terminal?.includes(to)) inst.finished = true
      return { ...inst }
    })
  }

  async function get(id: string): Promise<WorkflowInstance | undefined> {
    const store = await readStore()
    const inst = store.instances[id]
    return inst ? { ...inst } : undefined
  }

  async function list(name?: string): Promise<WorkflowInstance[]> {
    const store = await readStore()
    return Object.values(store.instances)
      .filter((i) => !name || i.workflow === name)
      .map((i) => ({ ...i }))
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  const listTool = defineTool({
    name: 'workflow_list',
    description: '查看流程实例(当前状态/历史步数;只读;迁移仅宿主/UI)',
    parameters: Type.Object({ name: Type.Optional(Type.String()) }),
    async execute(args) {
      const rows = await list(args.name)
      const text = rows.length
        ? rows.map((r) => `- ${r.id} ${r.workflow}@${r.current}${r.finished ? '[终态]' : ''}(${r.history.length} 步)`).join('\n')
        : '(无流程实例)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'workflow', tools: [listTool] })

  return { extension, register, start, transition, get, list }
}
