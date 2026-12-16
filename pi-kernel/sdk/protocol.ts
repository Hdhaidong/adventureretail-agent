// sdk/protocol.ts — 控制协议形状(与内核 ControlRpc 一一对应;单一真相源在 kernel/core/control-rpc.ts)
export { CONTROL_METHODS } from '../kernel/core/control-rpc.ts'
export type { JsonRpcRequest, JsonRpcResponse, ControlRpcResult, ControlRunner } from '../kernel/core/control-rpc.ts'
export type { AgentRunRequest, AgentRunResult } from '../kernel/core/agent-runner.ts'
