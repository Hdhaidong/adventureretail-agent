// kernel/core/control-rpc.ts — P0-② 控制协议 + SDK 核心（对齐 coding-agent stdin/stdout JSONL RPC）。
// 命令面：new_session / prompt / follow_up / abort / steer / clear_queue / list_sessions。
// 会话控制：running 注册表(AbortController) + steer 队列 + 待处理队列；写操作经 runner 咽喉点，
// 本模块不做任何业务裁决（零业务红线），只做「外部程序精细控制内核会话」的传输与状态机。
//
// v1 语义：
//   prompt      跑一个新回合（可选 sessionId，缺省 agent:<id> 续聊）
//   follow_up   对既有会话继续（= prompt 且强制 sessionId）
//   new_session 生成一个全新 sessionId（首个 prompt 时才真正建会话）
//   abort       中断正在运行的会话（AbortController）
//   steer       打断当前运行 + 把「转向消息」入队，下一轮 prompt/follow_up 会先消费并作为本轮输入
//   clear_queue 清空该会话的 steer/待处理队列
//   list_sessions 列出正在运行与有待处理/steer 的会话
//
// v2 扩展（后续）：steer 直插会话 context（需 AgentRunner 暴露 steer 钩子）、
//   模型级 clear_queue（清掉已进上下文但未消费的排队消息）、二进制帧与错误码细分。

import { randomUUID } from 'node:crypto'
import type { AgentRunRequest, AgentRunResult } from './agent-runner.ts'

/** 控制层只依赖「能跑一个回合」的最小接口（真实 AgentRunner 天然满足），便于假实现自测 */
export interface ControlRunner {
  run(req: AgentRunRequest): Promise<AgentRunResult>
}

export interface ControlRpcOptions {
  runner: ControlRunner
  onEvent?: (type: string, payload: unknown) => void
  /** v2.4 对齐上游 /model:会话模型热切换回调(宿主接 durable configure;缺省 = 协议应答但不落效果) */
  onSetModel?: (model: string) => void
}

export interface JsonRpcRequest {
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  id: string | number | null
  ok: boolean
  result?: Record<string, unknown>
  error?: string
}

export interface ControlRpcResult {
  text?: string
  sessionId?: string | null
  sessions?: string[]
  steerPending?: boolean
  model?: string
}

export const CONTROL_METHODS = ['new_session', 'prompt', 'follow_up', 'abort', 'steer', 'clear_queue', 'list_sessions', 'set_model'] as const

export class ControlRpc {
  private readonly running = new Map<string, AbortController>()
  private readonly steerQueues = new Map<string, string[]>()
  private readonly pendingQueues = new Map<string, string[]>()

  constructor(private readonly opts: ControlRpcOptions) {}

  /** 处理一行 JSONL（不含换行），返回响应对象；由调用方决定输出通道（stdin/stdout 或 HTTP 复用） */
  async handleLine(line: string): Promise<JsonRpcResponse> {
    let req: JsonRpcRequest
    try {
      req = JSON.parse(line) as JsonRpcRequest
    } catch {
      return { id: null, ok: false, error: '非法 JSONL 行：不是合法 JSON' }
    }
    const id = req.id ?? null
    try {
      const result = await this.dispatch(req.method ?? '', req.params ?? {})
      return { id, ok: true, result: result as unknown as Record<string, unknown> }
    } catch (error) {
      return { id, ok: false, error: (error as Error).message }
    }
  }

  private async dispatch(method: string, p: Record<string, unknown>): Promise<ControlRpcResult> {
    switch (method) {
      case 'new_session': {
        const agentId = String(p.agentId ?? '')
        if (!agentId) throw new Error('new_session 缺 agentId')
        const sessionId = `agent:${agentId}-${randomUUID().slice(0, 8)}`
        this.opts.onEvent?.('control/session-created', { sessionId, agentId })
        return { sessionId }
      }
      case 'prompt':
      case 'follow_up': {
        const agentId = String(p.agentId ?? '')
        const input = String(p.input ?? '')
        const sessionId = String(p.sessionId ?? '')
        if (!input) throw new Error(`${method} 缺 input`)
        if (method === 'follow_up' && !sessionId) throw new Error('follow_up 缺 sessionId')
        if (method === 'prompt' && !sessionId && !agentId) throw new Error('prompt 缺 agentId（无 sessionId 时必须给 agentId）')

        const effectiveSession = sessionId || `agent:${agentId}`
        // 消费 steer 队列：有转向消息则以它为本轮输入（打断后重定向）
        const steer = this.steerQueues.get(effectiveSession)?.shift()
        if (steer !== undefined && this.steerQueues.get(effectiveSession)?.length === 0) this.steerQueues.delete(effectiveSession)
        const runInput = steer ?? input

        const controller = new AbortController()
        this.running.set(effectiveSession, controller)
        this.opts.onEvent?.('control/run-started', { sessionId: effectiveSession, agentId: agentId || null, steer: steer !== undefined })
        try {
          const result = await this.opts.runner.run({
            agentId,
            sessionId: effectiveSession,
            input: runInput,
            signal: controller.signal,
          })
          this.opts.onEvent?.('control/run-finished', { sessionId: effectiveSession, agentId: result.sessionId ?? null })
          return { text: result.text, sessionId: result.sessionId, steerPending: steer !== undefined }
        } finally {
          this.running.delete(effectiveSession)
        }
      }
      case 'abort': {
        const sessionId = String(p.sessionId ?? '')
        if (!sessionId) throw new Error('abort 缺 sessionId')
        const controller = this.running.get(sessionId)
        if (controller) {
          controller.abort()
          this.opts.onEvent?.('control/aborted', { sessionId })
        }
        return { sessionId }
      }
      case 'steer': {
        const sessionId = String(p.sessionId ?? '')
        const message = String(p.message ?? '')
        if (!sessionId) throw new Error('steer 缺 sessionId')
        if (!message) throw new Error('steer 缺 message')
        const arr = this.steerQueues.get(sessionId) ?? []
        arr.push(message)
        this.steerQueues.set(sessionId, arr)
        // 打断当前运行：让下一轮 prompt/follow_up 读到转向消息
        this.running.get(sessionId)?.abort()
        this.opts.onEvent?.('control/steered', { sessionId })
        return { sessionId, steerPending: true }
      }
      case 'clear_queue': {
        const sessionId = String(p.sessionId ?? '')
        if (!sessionId) throw new Error('clear_queue 缺 sessionId')
        this.steerQueues.delete(sessionId)
        this.pendingQueues.delete(sessionId)
        return { sessionId }
      }
      case 'list_sessions': {
        const ids = new Set<string>([...this.running.keys(), ...this.steerQueues.keys(), ...this.pendingQueues.keys()])
        return { sessions: [...ids] }
      }
      case 'set_model': {
        // v2.4 对齐上游 /model:模型热切换走回调(宿主层落 durable configure;本层只管协议与校验)
        const model = String(p.model ?? '')
        if (!model) throw new Error('set_model 缺 model')
        this.opts.onSetModel?.(model)
        this.opts.onEvent?.('control/model-set', { model })
        return { model }
      }
      default:
        throw new Error(`未知控制命令「${method}」，支持：${CONTROL_METHODS.join('/')}`)
    }
  }

  /** 运行中会话数（自测用） */
  runningCount(): number {
    return this.running.size
  }

  /** steer 队列待处理消息数（自测用） */
  steerPendingCount(sessionId: string): number {
    return this.steerQueues.get(sessionId)?.length ?? 0
  }
}
