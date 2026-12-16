// durable/kernel-native.ts — 纯 pi-durable 装配根(SAW v2 Phase 3 on-ramp)。
// 把全部 native 模块装进一个 createDurableApp —— 替代 kernel/ Cordis 装配(host/kernel-app.ts createKernelApp):
//   experience / package-manager / processing-session / hot-reload / mcp / control / batch-executor /
//   telemetry / agent-runtime / agent-host(熔断) / agent-mesh / mailer / agent-react(defineTask)。
// 装配顺序红线:registry.install 必须先于任何 defineTask 运行(先装后跑,调度器经 extension.tasks 解析 kind)。
// M3 收口后 kernel/ 层弃用,本模块即 pi-kernel 唯一装配入口。

import { join } from 'node:path'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createDurableApp, type DurableApp } from './app.ts'
import { createNativeExperience, type NativeExperienceService } from './experience-native.ts'
import { createNativePackageManager, type NativePackageManagerService } from './package-manager-native.ts'
import { createNativeProcessingSession, type NativeProcessingSessionService } from './processing-session-native.ts'
import { createNativeHotHost, type NativeHotHostService } from './hot-reload-native.ts'
import { createNativeMcp, type NativeMcpService } from './mcp-native.ts'
import { createNativeControl, type NativeControlService } from './control-native.ts'
import { createNativeBatchExecutor, type NativeBatchExecutorService } from './batch-executor-native.ts'
import { createNativeTelemetry, type NativeTelemetryService } from './telemetry-native.ts'
import { createNativeAgentRuntime, appendAgentRun, type NativeAgentRuntimeService } from './agent-runtime-native.ts'
import { createNativeAgentHost, type NativeAgentHostService } from './agent-host-native.ts'
import { createNativeAgentMesh, type NativeAgentMeshService } from './agent-mesh-native.ts'
import { createNativeMailer, type NativeMailerService } from './mailer-native.ts'
import { createNativeAgentReact, type NativeAgentReactService } from './agent-react-native.ts'
import { createCodingTools, type CodingToolsService } from './coding-tools.ts'
import { defineCodemodeTool } from '../kernel/core/codemode.ts'
import { createNativeWorkflow, type NativeWorkflowService, type WorkflowDefinition } from './workflow-native.ts'
import { createNativeChannels, type NativeChannelsService, type ChannelProvider } from './channels-native.ts'
import { createNativeCredentials, type NativeCredentialsService } from './credentials-native.ts'
import { createNativeDocuments, type NativeDocumentsService } from './documents-native.ts'
import { createNativeArtifacts, type NativeArtifactsService } from './artifacts-native.ts'
import type { ApprovalGate } from '../extensions/approval-audit.ts'
import type { AgentDefinition } from '../kernel/types.ts'
import type { McpToolRegistry } from '../kernel/core/mcp-client.ts'
import type { ProcessingStage } from '../kernel/core/processing-session.ts'
import type { DataEndpoint } from './own-data.ts'

export interface NativeKernelOptions {
  stateDir: string
  /** BYO 模型(OpenAI 兼容端点);缺省 faux provider 填位(可启动,回复为 mock) */
  model?: { baseUrl: string; model: string; apiKey?: string }
  /** 分发 install root(缺省 <stateDir>/packages) */
  installRoot?: string
  /** 标准角色清单(agent-runtime/agent-react 用;缺省不装配 agent 面) */
  agents?: AgentDefinition[]
  /** ReAct 执行器注入(缺省空跑) */
  reactExecutor?: (req: { agentId: string; input: string; sessionId?: string }) => Promise<{ text: string; model: string; steps: number }>
  /** MCP 工具注册表(缺省空注册表) */
  mcpRegistry?: McpToolRegistry
  /** 知识库加工 stage 管线(缺省空) */
  processingStages?: ProcessingStage[]
  /** 自研数据端点(缺省不装配) */
  ownDataEndpoints?: DataEndpoint[]
  /** 邮件 outbox 目录(缺省 <stateDir>/outbox;配 smtp + consentGranted 才真发) */
  mailer?: { smtp?: { host: string; port?: number; username: string; password: string; from?: string }; consentGranted?: boolean; subjectPrefix?: string }
  /** telemetry 显式开启才采集(opt-in,缺省关) */
  telemetryEnabled?: boolean
  /** 编码工具链(bash/file_read/file_write/file_edit;路径监狱 + 审批闸门):提供即装配;sandbox 对齐 Codex 隔离威胁模型 */
  codingTools?: { workspaceRoot?: string; gate?: ApprovalGate; bashTimeoutMs?: number; sandbox?: import('./sandbox-provider.ts').SandboxProvider | 'local' | 'docker' }
  /** Codemode(v2.6,对齐 pi 内置):code_mode 工具(独立子进程 + JSONL 工具桥 + 审批闸);提供即装配 */
  codemode?: { gate?: ApprovalGate; timeoutMs?: number; maxChars?: number }
  /** 流程定义(声明式状态机):提供即装配 workflow-native */
  workflows?: WorkflowDefinition[]
  /** 真实渠道(WhatsApp/Telegram):提供即装配 channels-native;消息走审批升级协议 */
  channels?: { providers?: ChannelProvider[]; gate?: ApprovalGate }
}

export interface NativeKernel {
  readonly app: DurableApp
  /** faux provider 控制柄(无 BYO 模型时存在;测试用 setResponses 编排回复) */
  readonly faux: DurableApp['faux']
  experience: NativeExperienceService
  packages: NativePackageManagerService
  processing: NativeProcessingSessionService
  hotReload: NativeHotHostService
  mcp: NativeMcpService
  control: NativeControlService
  batch: NativeBatchExecutorService
  telemetry: NativeTelemetryService
  agentRuntime: NativeAgentRuntimeService | null
  agentPause: NativeAgentHostService
  mesh: NativeAgentMeshService
  mailer: NativeMailerService
  agentReact: NativeAgentReactService | null
  coding: CodingToolsService | null
  workflow: NativeWorkflowService
  channels: NativeChannelsService
  credentials: NativeCredentialsService
  documents: NativeDocumentsService
  artifacts: NativeArtifactsService
  close(): Promise<void>
}

export async function createNativeKernelApp(opts: NativeKernelOptions): Promise<NativeKernel> {
  const stateDir = opts.stateDir.replaceAll('\\', '/')
  const app = await createDurableApp({
    stateDir,
    ...(opts.model ? { model: opts.model } : {}),
  })

  // 装配(全部 register 完才跑任务 —— 先装后跑红线)
  const experience = createNativeExperience(app.harness)
  const packages = createNativePackageManager(app.harness, { installRoot: opts.installRoot ?? join(stateDir, 'packages') })
  const processing = createNativeProcessingSession(app.harness, { stages: opts.processingStages ?? [] })
  const hotReload = createNativeHotHost()
  const mcp = createNativeMcp(opts.mcpRegistry ?? (await makeEmptyRegistry()))
  const batch = createNativeBatchExecutor()
  const telemetry = createNativeTelemetry(app.harness, { enabled: opts.telemetryEnabled === true })
  const agentPause = createNativeAgentHost(app.harness)
  const mesh = createNativeAgentMesh(app.harness)
  const mailer = createNativeMailer({
    outboxDir: join(stateDir, 'outbox'),
    ...(opts.mailer?.smtp ? { smtp: opts.mailer.smtp } : {}),
    consentGranted: opts.mailer?.consentGranted,
    subjectPrefix: opts.mailer?.subjectPrefix,
  })
  // 编码工具链(opt-in):路径监狱 + 审批闸门;写工具名单供 autonomy 层接 writeTools
  const coding = opts.codingTools
    ? createCodingTools({
        workspaceRoot: opts.codingTools.workspaceRoot ?? join(stateDir, 'workspace'),
        ...(opts.codingTools.gate ? { gate: opts.codingTools.gate } : {}),
        ...(opts.codingTools.bashTimeoutMs !== undefined ? { bashTimeoutMs: opts.codingTools.bashTimeoutMs } : {}),
        ...(opts.codingTools.sandbox !== undefined ? { sandbox: opts.codingTools.sandbox } : {}),
      })
    : null
  // 流程引擎(补回 Cordis 移除丢失的能力):构造期声明预注册
  const workflow = createNativeWorkflow(app.harness, opts.workflows)
  // Codemode(v2.6):code_mode 工具(写操作,过审批闸)
  const codemodeTool = opts.codemode ? defineCodemodeTool(opts.codemode) : null
  // 真实渠道(WhatsApp/Telegram):对外发信走审批升级协议
  const channels = createNativeChannels(app.harness, {
    ...(opts.channels?.providers ? { providers: opts.channels.providers } : {}),
    ...(opts.channels?.gate ? { gate: opts.channels.gate } : {}),
  })
  // 凭据/文档/产物(v2.2.0):credentials(env 记账+opt-in vault)/documents(修订历史)/artifacts(sha256 台账)
  const credentials = createNativeCredentials(app.harness, { stateDir })
  const documents = createNativeDocuments(app.harness)
  const artifacts = createNativeArtifacts(app.harness, { stateDir })

  // agent 面(可选;agents 清单 + runner 注入才装配)
  let agentRuntime: NativeAgentRuntimeService | null = null
  let agentReact: NativeAgentReactService | null = null
  let control: NativeControlService | null = null
  if (opts.agents?.length) {
    // 核心执行器(模型循环,注入) + 治理边界(agentId 必须已注册) + 历史落 Doc(单一真相源,双路径共用)
    const runCore = async (req: { agentId: string; input: string; sessionId?: string }) => {
      if (!opts.agents!.some((a) => a.id === req.agentId)) {
        throw new Error(`未知 Agent「${req.agentId}」,已注册:${opts.agents!.map((a) => a.id).join('、')}`)
      }
      return (opts.reactExecutor ?? (async () => ({ text: '(未配置执行器)', model: 'none', steps: 0 })))({
        agentId: req.agentId,
        input: req.input,
        ...(req.sessionId ? { sessionId: req.sessionId } : {}),
      })
    }
    agentRuntime = createNativeAgentRuntime(app.harness, {
      agents: opts.agents,
      runner: runCore,
    })
    agentReact = createNativeAgentReact(app.harness, {
      executor: async (req) => {
        const result = await runCore(req)
        await appendAgentRun(app.harness, { agentId: req.agentId, input: req.input, text: result.text, model: result.model, steps: result.steps })
        // 自进化:跑完自动记录经验(统一走 native defineDoc 真相源,持久化)
        await experience.record({
          task: req.input,
          approach: 'agent-react',
          result: 'ok',
          lesson: result.text.slice(0, 200),
          tags: [req.agentId],
        })
        return result
      },
    })
    control = createNativeControl({
      run: async (req) => {
        const result = await (opts.reactExecutor ?? (async () => ({ text: '(未配置执行器)', model: 'none', steps: 0 })))({
          agentId: req.agentId,
          input: req.input ?? '',
          ...(req.sessionId ? { sessionId: req.sessionId } : {}),
        })
        return { text: result.text, steps: result.steps, toolCalls: [], usage: { requests: 1, retries: 0, inputTokens: 0, outputTokens: 0 }, model: result.model, sessionId: req.sessionId ?? null }
      },
    }, {
      // v2.4 对齐上游 /model:set_model 落 durable configure(下一回合生效;失败静默吞掉,不炸协议帧)
      onSetModel: (model) => {
        void app.root
          .configure({ model: { provider: app.model.provider, modelId: model } }, BACKGROUND_CONTEXT)
          .catch(() => undefined)
      },
    })
  }

  // 先装后跑:全部 extension 注册进 registry(含 agent-react 的 defineTask)
  const extensions = [
    experience.extension,
    packages.extension,
    processing.extension,
    hotReload.extension,
    mcp.extension,
    batch.extension,
    telemetry.extension,
    agentPause.extension,
    mesh.extension,
    mailer.extension,
    workflow.extension,
    channels.extension,
    credentials.extension,
    documents.extension,
    artifacts.extension,
    ...(codemodeTool ? [codemodeTool] : []),
    ...(coding ? [coding.extension] : []),
    ...(agentRuntime ? [agentRuntime.extension] : []),
    ...(agentReact ? [agentReact.extension] : []),
    ...(control ? [control.extension] : []),
  ]
  for (const extension of extensions) app.registry.install(extension)

  return {
    app,
    faux: app.faux,
    experience,
    packages,
    processing,
    hotReload,
    mcp,
    control: control ?? (undefined as unknown as NativeControlService),
    batch,
    telemetry,
    agentRuntime,
    agentPause,
    mesh,
    mailer,
    workflow,
    channels,
    credentials,
    documents,
    artifacts,
    coding,
    agentReact,
    async close() {
      await app.close()
    },
  }
}

async function makeEmptyRegistry(): Promise<import('../kernel/core/mcp-client.ts').McpToolRegistry> {
  const { McpToolRegistry } = await import('../kernel/core/mcp-client.ts')
  return new McpToolRegistry()
}
