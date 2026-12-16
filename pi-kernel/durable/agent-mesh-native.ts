// durable/agent-mesh-native.ts — Agent Mesh 委派(官方 pi-durable 原语版,SAW v2 迁移 Phase 2)。
// 真相源 = defineDoc session 单例(ar.agent.mesh,委派记录 + 子花费累计);治理规则在 durable 层裁决:
//   - 一层嵌套刹车:父本身是委派(depth>=1)不可再委派(对齐 kernel/plugins/agent-host agent_delegate);
//   - 自治单调性:子自治等级不得高于父;
//   - 花费父子组合:子花费计入父账本(本 Doc 记 rollup;硬上限裁决仍在 CostLedger)。
// 与旧 kernel/plugins/agent-host 并行(M3 收口前旧模块保留)。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

type MeshDelegation = {
  id: string
  parentId: string
  childId: string
  /** 父的委派深度(宿主直发=0);子=父+1 */
  depth: number
  autonomyParent: 'observe' | 'draft' | 'act'
  autonomyChild: 'observe' | 'draft' | 'act'
  task: string
  /** 子花费累计 tokens(rollup 进父视角) */
  spendTokens: number
  createdAt: string
}

type MeshState = {
  seq: number
  delegations: MeshDelegation[]
}

function initialMesh(): MeshState {
  return { seq: 0, delegations: [] }
}

export const AgentMeshDoc = defineDoc<MeshState>({
  kind: 'ar.agent.mesh',
  version: 1,
  scope: 'session',
  initial: initialMesh,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.agent.mesh: 无法迁移版本 ${fromVersion}`)
    return value as MeshState
  },
})

const AUTONOMY_RANK: Record<'observe' | 'draft' | 'act', number> = { observe: 0, draft: 1, act: 2 }

export type DelegateInput = {
  parentId: string
  childId: string
  /** 父的当前委派深度(宿主直发=0) */
  parentDepth: number
  autonomyParent: 'observe' | 'draft' | 'act'
  autonomyChild: 'observe' | 'draft' | 'act'
  task: string
}

export interface NativeAgentMeshService {
  readonly extension: Extension
  delegate(input: DelegateInput): Promise<MeshDelegation>
  list(parentId?: string): Promise<MeshDelegation[]>
  recordSpend(delegationId: string, tokens: number): Promise<number>
  spendOf(parentId: string): Promise<number>
}

export function createNativeAgentMesh(harness: Harness): NativeAgentMeshService {
  const context: Context = BACKGROUND_CONTEXT

  function mutate<T>(change: (store: MeshState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(AgentMeshDoc)
      return change(doc)
    }, context)
  }

  async function readMesh(): Promise<MeshState> {
    const snapshot = await harness.snapshot(AgentMeshDoc, context)
    return snapshot ?? initialMesh()
  }

  async function delegate(input: DelegateInput): Promise<MeshDelegation> {
    if (input.parentDepth >= 1) {
      throw new Error(`一层嵌套刹车:委派深度 ${input.parentDepth} 的 agent 不可再委派(子 ${input.childId})`)
    }
    if (AUTONOMY_RANK[input.autonomyChild] > AUTONOMY_RANK[input.autonomyParent]) {
      throw new Error(`自治单调性:子 ${input.childId}(${input.autonomyChild}) 不得高于父 ${input.parentId}(${input.autonomyParent})`)
    }
    return mutate((store) => {
      const delegation: MeshDelegation = {
        id: `dlg-${++store.seq}`,
        parentId: input.parentId,
        childId: input.childId,
        depth: input.parentDepth + 1,
        autonomyParent: input.autonomyParent,
        autonomyChild: input.autonomyChild,
        task: input.task,
        spendTokens: 0,
        createdAt: new Date().toISOString(),
      }
      store.delegations.push(delegation)
      return { ...delegation }
    })
  }

  async function list(parentId?: string): Promise<MeshDelegation[]> {
    const mesh = await readMesh()
    const rows = parentId ? mesh.delegations.filter((d) => d.parentId === parentId) : mesh.delegations
    return rows.map((d) => ({ ...d }))
  }

  async function recordSpend(delegationId: string, tokens: number): Promise<number> {
    return mutate((store) => {
      const d = store.delegations.find((x) => x.id === delegationId)
      if (!d) throw new Error(`委派不存在:${delegationId}`)
      d.spendTokens += tokens
      return d.spendTokens
    })
  }

  async function spendOf(parentId: string): Promise<number> {
    const mesh = await readMesh()
    return mesh.delegations.filter((d) => d.parentId === parentId).reduce((n, d) => n + d.spendTokens, 0)
  }

  const listTool = defineTool({
    name: 'mesh_list',
    description: '查看 Agent Mesh 委派记录(父子/深度/自治/花费;只读)',
    parameters: Type.Object({}),
    async execute() {
      const rows = await list()
      const text = rows.length
        ? rows.map((d) => `- ${d.id} ${d.parentId}→${d.childId} depth=${d.depth} spend=${d.spendTokens}`).join('\n')
        : '(无委派记录)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'agent-mesh', tools: [listTool] })

  return { extension, delegate, list, recordSpend, spendOf }
}

export type { MeshDelegation }
