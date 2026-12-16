// durable/agent-react-native.ts — Agent ReAct 单次运行(官方 pi-durable 任务版,SAW v2 迁移 Phase 2)。
// 单次 agent 回合 = defineTask 'ar.agent.react.run'(官方任务语义:可中止/可观测/后台承载);
// ReAct 循环体(模型↔工具)经 executor 注入(v1 复用核心 loop;Phase 3 弃 kernel/ 时由 durable 实现替换)。
// 运行历史持久化在 agent-runtime-native(ar.agent.runtime);本模块负责「单次运行的官方任务承载」。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { ROOT_CONVERSATION_ID, defineExtension, defineTask, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

export type AgentReactInput = {
  agentId: string
  input: string
  sessionId?: string
}

type AgentReactState = AgentReactInput & {
  phase: 'run'
}

export type AgentReactResult = {
  ok: boolean
  text?: string
  model?: string
  steps?: number
  error?: string
}

/** ReAct 执行器(注入):跑一个回合;v1 = 核心 loop,Phase 3 换 durable 实现 */
export type AgentReactExecutor = (req: AgentReactInput) => Promise<Omit<AgentReactResult, 'ok'>> | Omit<AgentReactResult, 'ok'>

export interface NativeAgentReactService {
  readonly extension: Extension
  run(req: AgentReactInput): Promise<AgentReactResult>
}

export function createNativeAgentReact(harness: Harness, opts: { executor: AgentReactExecutor }): NativeAgentReactService {
  const context: Context = BACKGROUND_CONTEXT

  /** 单次 ReAct 运行的官方任务(执行器错误折算成 completed+ok:false,与 task-queue-native 同构) */
  const reactTask = defineTask<AgentReactInput, AgentReactState, AgentReactResult, object>({
    name: 'ar.agent.react.run',
    version: 1,
    initial(input) {
      return { phase: 'run', agentId: input.agentId, input: input.input, ...(input.sessionId ? { sessionId: input.sessionId } : {}) }
    },
    phases: {
      run: async (task, runtime, ctx) => {
        const checkpoint = task.state.checkpoint
        let result: AgentReactResult
        try {
          const outcome = await opts.executor({
            agentId: checkpoint.agentId,
            input: checkpoint.input,
            ...(checkpoint.sessionId ? { sessionId: checkpoint.sessionId } : {}),
          })
          result = { ok: true, ...outcome }
        } catch (error) {
          result = { ok: false, error: error instanceof Error ? error.message : String(error) }
        }
        await runtime.commit(
          () => ({
            status: 'terminal' as const,
            outcome: { status: 'completed' as const, result },
          }),
          ctx,
        )
      },
    },
    abort: async (_task, runtime, ctx) => {
      await runtime.commit(
        () => ({
          status: 'terminal' as const,
          outcome: { status: 'aborted' as const, reason: 'Agent 运行被中止' },
        }),
        ctx,
      )
    },
  })

  async function run(req: AgentReactInput): Promise<AgentReactResult> {
    const nativeId = await harness.commit(
      (tx: Tx) =>
        tx.createTask(reactTask, req, {
          ownership: { kind: 'conversation' },
          conversationId: ROOT_CONVERSATION_ID,
          background: true,
          abandonOnRestart: true,
        }),
      context,
    )
    const settled = await harness.waitForTask(nativeId, context)
    const outcome = settled.state.outcome
    if (outcome.status === 'completed') return outcome.result
    if (outcome.status === 'aborted') return { ok: false, error: outcome.reason ?? '运行被中止' }
    return { ok: false, error: `运行未完成(${outcome.status})` }
  }

  const runTool = defineTool({
    name: 'agent_react_run',
    description: '以官方 durable 任务承载跑一个 Agent ReAct 回合(可中止/可观测)',
    parameters: Type.Object({ agentId: Type.String(), input: Type.String(), sessionId: Type.Optional(Type.String()) }),
    async execute(args) {
      const result = await run({ agentId: args.agentId, input: args.input, ...(args.sessionId ? { sessionId: args.sessionId } : {}) })
      return { output: [{ type: 'text', text: result.ok ? (result.text ?? '') : `运行失败:${result.error}` }] }
    },
  })

  // tasks 字段必带:调度器经 extension.tasks 解析任务 kind(同 task-queue-native;漏掉则任务永不执行,waitForTask 永挂)
  const extension = defineExtension({ name: 'agent-react', tools: [runTool], tasks: [reactTask] })

  return { extension, run }
}
