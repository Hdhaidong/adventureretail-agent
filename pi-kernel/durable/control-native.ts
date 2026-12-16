// durable/control-native.ts — 控制协议(官方 pi-durable 原语版,SAW v2 迁移)。
// 纯内存模块(会话运行注册表 + JSONL 协议),无 defineDoc;只把控制命令包成 defineExtension + 工具。
// ControlRpc 复用旧 kernel/core/control-rpc.ts(协议状态机无需迁移),本模块即 durable 装配面。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import { ControlRpc, type ControlRunner, type ControlRpcResult } from '../kernel/core/control-rpc.ts'

export interface NativeControlService {
  readonly extension: Extension
  rpc: ControlRpc
  newSession(agentId: string): Promise<ControlRpcResult>
  prompt(agentId: string, input: string, sessionId?: string): Promise<ControlRpcResult>
  followUp(sessionId: string, input: string): Promise<ControlRpcResult>
  abort(sessionId: string): Promise<ControlRpcResult>
  steer(sessionId: string, message: string): Promise<ControlRpcResult>
  clearQueue(sessionId: string): Promise<ControlRpcResult>
  listSessions(): Promise<ControlRpcResult>
  /** v2.4 对齐上游 /model:会话模型热切换(宿主经 onSetModel 落 durable configure) */
  setModel(model: string): Promise<ControlRpcResult>
}

export function createNativeControl(runner: ControlRunner, opts?: { onEvent?: (type: string, payload: unknown) => void; onSetModel?: (model: string) => void }): NativeControlService {
  const rpc = new ControlRpc({ runner, onEvent: opts?.onEvent, ...(opts?.onSetModel ? { onSetModel: opts.onSetModel } : {}) })

  async function dispatch(method: string, params: Record<string, unknown>): Promise<ControlRpcResult> {
    const resp = await rpc.handleLine(JSON.stringify({ method, params }))
    if (!resp.ok) throw new Error(resp.error ?? 'unknown error')
    return resp.result as unknown as ControlRpcResult
  }

  function textOf(result: ControlRpcResult): string {
    if (result.text !== undefined) return result.text
    if (result.sessionId !== undefined) return `sessionId=${result.sessionId}`
    if (result.sessions) return `sessions=${result.sessions.join(',')}`
    return JSON.stringify(result)
  }

  const promptTool = defineTool({
    name: 'control_prompt',
    description: '跑一个 agent 回合(会话控制协议)',
    parameters: Type.Object({ agentId: Type.String(), input: Type.String(), sessionId: Type.Optional(Type.String()) }),
    async execute(args) {
      const result = await dispatch('prompt', { agentId: args.agentId, input: args.input, ...(args.sessionId ? { sessionId: args.sessionId } : {}) })
      return { output: [{ type: 'text', text: textOf(result) }] }
    },
  })

  const newSessionTool = defineTool({
    name: 'control_new_session',
    description: '生成一个全新会话(控制协议)',
    parameters: Type.Object({ agentId: Type.String() }),
    async execute(args) {
      const result = await dispatch('new_session', { agentId: args.agentId })
      return { output: [{ type: 'text', text: textOf(result) }] }
    },
  })

  const abortTool = defineTool({
    name: 'control_abort',
    description: '中断正在运行的会话(控制协议)',
    parameters: Type.Object({ sessionId: Type.String() }),
    async execute(args) {
      const result = await dispatch('abort', { sessionId: args.sessionId })
      return { output: [{ type: 'text', text: textOf(result) }] }
    },
  })

  const steerTool = defineTool({
    name: 'control_steer',
    description: '打断会话并注入转向消息(控制协议)',
    parameters: Type.Object({ sessionId: Type.String(), message: Type.String() }),
    async execute(args) {
      const result = await dispatch('steer', { sessionId: args.sessionId, message: args.message })
      return { output: [{ type: 'text', text: textOf(result) }] }
    },
  })

  const extension = defineExtension({ name: 'control', tools: [promptTool, newSessionTool, abortTool, steerTool] })

  return {
    extension,
    rpc,
    newSession: (agentId) => dispatch('new_session', { agentId }),
    prompt: (agentId, input, sessionId) => dispatch('prompt', { agentId, input, ...(sessionId ? { sessionId } : {}) }),
    followUp: (sessionId, input) => dispatch('follow_up', { sessionId, input }),
    abort: (sessionId) => dispatch('abort', { sessionId }),
    steer: (sessionId, message) => dispatch('steer', { sessionId, message }),
    clearQueue: (sessionId) => dispatch('clear_queue', { sessionId }),
    listSessions: () => dispatch('list_sessions', {}),
    setModel: (model) => dispatch('set_model', { model }),
  }
}

export { ControlRpc }
export type { ControlRunner, ControlRpcResult }
