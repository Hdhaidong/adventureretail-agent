// durable/app.ts — pi-durable 底座新内核装配(PLAN-v3 M1 / v2 迁移 M0)。
// 会话/模型轮次/工具执行/审批/事件全部落在 durable 原语上:
// SQLite 单库先落盘再执行,进程任意重启后状态从盘恢复(重开续跑 + requestId 幂等)。
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createModels, createProvider } from '@earendil-works/pi-ai/models'
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import {
  Harness,
  createRegistry,
  type Conversation,
  type Extension,
  type ModelRef,
} from '@earendil-works/pi-durable'
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node'

export interface DurableModelConfig {
  baseUrl: string
  model: string
  apiKey?: string
}

export interface DurableAppOptions {
  /** 状态目录:全部会话/任务/文档落在单库 <stateDir>/state.sqlite */
  stateDir: string
  /** BYO 模型(OpenAI 兼容端点);缺省时以 faux provider 填位(可启动,回复为 mock) */
  model?: DurableModelConfig
  /** 能力下发位(M2 起:capability-runtime / approval-audit 等 durable Extension) */
  extensions?: Extension[]
}

export interface DurableApp {
  readonly harness: Harness
  readonly root: Conversation
  readonly model: ModelRef
  /** 只读投影数据源(M3 控制台:scanConversations 会话清单) */
  readonly storage: Awaited<ReturnType<typeof openNodeSqliteStorage>>
  /** 注册表快照(M3 控制台:工具清单) */
  readonly registry: ReturnType<typeof createRegistry>
  /** faux provider 控制柄(无 BYO 模型时存在;测试用 setResponses 编排回复) */
  readonly faux?: ReturnType<typeof fauxProvider>
  close(): Promise<void>
}

const BYO_PROVIDER_ID = 'ar-byo'

export async function createDurableApp(opts: DurableAppOptions): Promise<DurableApp> {
  const context = BACKGROUND_CONTEXT
  const models = createModels()
  let model: ModelRef
  let faux: ReturnType<typeof fauxProvider> | undefined
  if (opts.model) {
    const { baseUrl, model: modelId, apiKey } = opts.model
    const provider = createProvider({
      id: BYO_PROVIDER_ID,
      name: 'AR BYO(OpenAI 兼容)',
      baseUrl,
      auth: {
        apiKey: {
          name: 'AR BYO model API key',
          resolve: async () =>
            apiKey
              ? { auth: { apiKey }, source: 'AR_MODEL_API_KEY / cli-app 配置' }
              : undefined,
        },
      },
      models: [
        {
          id: modelId,
          name: modelId,
          api: 'openai-completions',
          provider: BYO_PROVIDER_ID,
          baseUrl,
          reasoning: false,
          input: ['text'],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 128000,
          maxTokens: 8192,
        },
      ],
      api: openAICompletionsApi(),
    })
    models.setProvider(provider)
    model = { provider: BYO_PROVIDER_ID, modelId }
  } else {
    const fauxHandle = fauxProvider()
    models.setProvider(fauxHandle.provider)
    model = { provider: 'faux', modelId: 'faux-1' }
    faux = fauxHandle
  }

  const registry = createRegistry()
  for (const extension of opts.extensions ?? []) registry.install(extension)

  mkdirSync(opts.stateDir, { recursive: true })
  const storage = await openNodeSqliteStorage(join(opts.stateDir, 'state.sqlite'))
  const harness = await Harness.open(storage, { models, registry }, context)
  const root = await harness.root(context, { agent: { model } })
  harness.resume()
  return {
    harness,
    root,
    model,
    storage,
    registry,
    ...(faux ? { faux } : {}),
    async close() {
      await harness.close(context)
    },
  }
}
