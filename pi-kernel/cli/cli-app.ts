// cli/cli-app.ts — pi-kernel 品牌客户端装配(durable 新核,PLAN-v3 M1)。
// 选项 A 架构(2026-10-19):code 壳自带装配 —— 直接对接 durable/app.ts 的
// createDurableApp + 按需挂 extension;host/brand-app.ts 已废弃删除,本文件为
// 唯一装配处(WebUI 入口 host/brand-main.ts 与 code 入口 cli/cli-main.ts 共用)。
// 首发定义(PLAN-v2):不带业务的品牌 agent —— 无 crm/retail/whatnot 插件、无 demo,
// 只装 底座通用件 + capability-runtime(数据下拉/数据上传/能力 token 计量)+ 品牌控制台。
// 双形态:code 版(cli REPL,console 缺省 8901 经 cli-main 显式传入)与 WebUI 版
// (brand-main,console 缺省 8900)共用本装配;crm-plugin opt-in(缺省不装配,
// 守品牌底座纯形态红线)。JSONL 先落盘、重开续跑、requestId 幂等。

import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createDurableApp } from '../durable/app.ts'
import type { DurableApp, DurableModelConfig } from '../durable/app.ts'
import type { Extension } from '@earendil-works/pi-durable'
import { createCapabilityRuntime } from '../extensions/capability-runtime.ts'
import type { CapabilityRuntime } from '../extensions/capability-runtime.ts'
import { createTaskQueue } from '../durable/task-queue.ts'
import type { TaskExecutor, TaskQueueService } from '../durable/task-queue.ts'
import { createMessageGateway } from '../durable/message-gateway.ts'
import type { ChannelDescriptor, MessageGateway } from '../durable/message-gateway.ts'
import { createNativeCredentials } from '../durable/credentials-native.ts'
import { createNativeDocuments } from '../durable/documents-native.ts'
import { createNativeArtifacts } from '../durable/artifacts-native.ts'
import { createNativeChannels, WhatsAppProvider, TelegramProvider } from '../durable/channels-native.ts'
import { SlackProvider } from '../durable/channel-providers.ts'
import { createChannelInboundRouter, createChannelWebhookHandler } from '../durable/channel-inbound.ts'
import { defineCodemodeTool } from '../kernel/core/codemode.ts'
import { createAmazonSpApiIfConfigured } from '../durable/amazon-spapi-native.ts'
import { createWalmartApiIfConfigured } from '../durable/walmart-api-native.ts'
import { extractAssistantText } from './print-main.ts'
import { createDraftGate, createOutboxDeliverer } from '../durable/draft-gate.ts'
import type { DraftDeliverer, DraftGate } from '../durable/draft-gate.ts'
import { createDraftDeliverer, createMailerTransport, type MailerOptions } from '../durable/mailer.ts'
import { createDataDelivery } from '../durable/data-delivery.ts'
import type { DataDelivery, DataSourceConfig } from '../durable/data-delivery.ts'
import { createEscalation } from '../durable/escalation.ts'
import type { Escalation } from '../durable/escalation.ts'
import { createProgressList } from '../durable/progress-list.ts'
import type { ProgressList } from '../durable/progress-list.ts'
import { createRequestBroker } from '../durable/request-broker.ts'
import type { RequestBroker } from '../durable/request-broker.ts'
import { createSessionRoots } from '../durable/session-roots.ts'
import type { SessionRootsService } from '../durable/session-roots.ts'
import { createCollabBoard } from '../durable/collab-board.ts'
import type { CollabBoard } from '../durable/collab-board.ts'
import { createBusinessRegistry } from '../durable/business-registry.ts'
import type { BusinessRegistry } from '../durable/business-registry.ts'
import { createConnectionsRegistry } from '../durable/connections-registry.ts'
import type { ConnectionsRegistry } from '../durable/connections-registry.ts'
import { createKnowledgeRuntime } from '../durable/knowledge-pack.ts'
import type { KnowledgeRuntime } from '../durable/knowledge-pack.ts'
import { createNotificationCenter } from '../durable/notification-center.ts'
import type { NotificationCenter } from '../durable/notification-center.ts'
import { createPersonaRuntime } from '../durable/persona.ts'
import { createSkillsRuntime } from '../durable/skills-registry.ts'
import { createWebhookGateway } from '../durable/webhook-gateway.ts'
import { createInsightEngine } from '../durable/insight-engine.ts'
import type { InsightEngine } from '../durable/insight-engine.ts'
import type { WebhookGateway } from '../durable/webhook-gateway.ts'
import type { PersonaRuntime } from '../durable/persona.ts'
import type { SkillsRuntime } from '../durable/skills-registry.ts'
import { createCompaction } from '../durable/compaction.ts'
import type { Compaction, SpanSummarizer } from '../durable/compaction.ts'
import { createApprovalAudit } from '../extensions/approval-audit.ts'
import type { ApprovalAudit, ApprovalUI } from '../extensions/approval-audit.ts'
import { createAutonomyExtension } from '../durable/autonomy.ts'
import type { AutonomyMode } from '../durable/autonomy.ts'
import { createDurableConsole } from '../durable/projections.ts'
import type { DurableConsole } from '../durable/projections.ts'

export const ADVENTURE_RETAIL_BRAND = {
  mark: 'AR',
  name: 'Adventureretail',
  tagline: 'Console · 开箱即用 · 能力持续更新',
} as const

function envStr(v: string | undefined): string | undefined {
  return v && v.length > 0 ? v : undefined
}

function num(v: string | undefined): number | undefined {
  const parsed = envStr(v)
  if (parsed === undefined) return undefined
  const n = Number.parseInt(parsed, 10)
  return Number.isFinite(n) ? n : undefined
}

function autonomyMode(v: string | undefined): AutonomyMode {
  const s = envStr(v)
  return s === 'draft' || s === 'act' ? s : 'observe'
}

/** 入口级 .env 加载(headless/桌面双入口调用):从仓根 .env 读 AR 与 PI_KERNEL 前缀配置。
 *  已有环境变量优先(不覆盖);文件不存在时静默跳过;测试不经此加载(直接 import 装配函数)。 */
export function loadBrandEnvFile(): void {
  const envPath = join(dirname(fileURLToPath(import.meta.url)), '..', '.env')
  try {
    process.loadEnvFile(envPath)
  } catch {
    // .env 不存在或不可读:维持现有 process.env
  }
}

export interface CliAppOptions {
  /** 状态目录,默认 env PI_KERNEL_STATE_DIR 或 .pi-kernel-state;会话落在 <stateDir>/conversations */
  stateDir?: string
  /** BYO 模型(OpenAI 兼容端点,env AR_MODEL_*);缺省时 faux provider 填位 */
  model?: DurableModelConfig
  /** 能力下发位(叠加在默认装配的 capability/approval/autonomy 之后) */
  extensions?: Extension[]
  /** Codemode 工具面(v2.6):code_mode(独立子进程 + 审批闸);false = 不装配;缺省启用 */
  codemode?: false | { timeoutMs?: number; maxChars?: number }
  /** 每日 token 预算上限(env AR_TOKEN_BUDGET);0 = 不设预算,超限后数据工具拒绝执行 */
  budgetTokensPerDay?: number
  /** 自治模式(env AR_AUTONOMY):observe 拦截写工具 / draft 经审批放行 / act 免审;默认 observe */
  autonomyMode?: AutonomyMode
  /** 写工具清单(与 capability 内置写名单合并,供自治拦截/审批) */
  writeTools?: string[]
  /** 审批 UI(如 TUI confirm);缺省走 headless 策略 */
  approvalUI?: ApprovalUI
  /** 无 UI 时审批策略,默认 deny(安全优先) */
  headlessApproval?: 'deny' | 'allow'
  /** 测试注入 mock fetch 用 */
  fetchImpl?: typeof fetch
  /** 控制台端口,默认 8900(env AR_CONSOLE_PORT;code 版经 cli-main 显式传 8901);0 = 系统分配(测试用) */
  consolePort?: number
  /** 控制台 Bearer token(env AR_CONSOLE_TOKEN);未设 = 无需鉴权 */
  consoleToken?: string
  /** 任务队列配置(executor/intervalMs);false = 不装配;缺省启用(空跑执行器) */
  taskQueue?: { executor?: TaskExecutor; intervalMs?: number } | false
  /** 消息网关(频道一级模块):渠道目录注入(真实凭据由宿主插件经 binding 注入);
   *  false = 不装配;缺省启用(whatsapp/wecom/slack 三平台 mock 占位) */
  messageGateway?: { channels?: ChannelDescriptor[] } | false
  /** 审批闸门(PK-1:AI 对外消息必先生成待审草稿,人工确认后经 outbox 投递):
   *  deliverer/ttlMs 注入;false = 不装配;缺省启用(outbox MOCK 落盘投递) */
  draftGate?: { deliverer?: DraftDeliverer; ttlMs?: number } | false
  /** 邮件通道(可选):配置后 draft-gate 投递自动接 SMTP(consentGranted=true 真发,否则 MOCK 落盘) */
  mailer?: MailerOptions
  /** 数据下达(模块③:manifest 增量同步入本地仓 datastore/):
   *  sources 注入真实数据源、fetchImpl 测试替换;false = 不装配;缺省启用(空源 ——
   *  底座零业务红线,数据源由宿主注入;data_sync 接入自治写名单) */
  dataDelivery?: { sources?: DataSourceConfig[]; fetchImpl?: typeof fetch } | false
  /** 任务清单(P1:任务拆解/清单/目标):todo_write 三态清单 + progress.jsonl 事件流;
   *  false = 不装配;缺省启用(Progress 面板数据源,零业务) */
  progressList?: false
  /** 请求闸门(P2:抑制 ask_user 打断):question/plan/directory + 无人值守按会话开关;
   *  false = 不装配;缺省启用(无人值守会话下 request 自动降级不阻塞,零业务) */
  requestBroker?: false
  /** 会话级沙箱授权分级(P3:对齐 OpenWorker coworker.roots):workspace 隐式根
   *  + extra 显式授权根(读写分级);workspaceRoot 注入宿主工作根落点(如 E:\{session_id},
   *  缺省 <stateDir>/workspace/<sessionId>);false = 不装配;缺省启用(零业务) */
  sessionRoots?: { workspaceRoot?: (sessionId: string) => string } | false
  /** 协作工作板(P4:对齐 OpenWorker coworker.teams / selfwake):board 状态机
   *  (propose→approve→claim→submit→verify)+ journal 日志 + sleep_for 自唤醒节拍;
   *  baseIntervalMin/maxIntervalMin 注入唤醒基准/封顶(缺省 3/20 分钟);
   *  false = 不装配;缺省启用(零业务,核准/复核/策略写仅宿主/UI) */
  collabBoard?: { baseIntervalMin?: number; maxIntervalMin?: number } | false
  /** 业务清单底座(对齐 OpenWorker 业务/能力卡片信息结构):登记业务线/状态/阶段/主责/KPI,
   *  面板「业务清单」唯一渲染源;写仅宿主/UI(不作模型工具),模型只读面 business_list;
   *  false = 不装配;缺省启用(零业务) */
  businessRegistry?: false
  /** 连接底座(对齐 OpenWorker connections):账号/渠道/数据源接入状态 + 健康度,
   *  面板「连接」唯一渲染源;写仅宿主/UI(不作模型工具),模型只读面 connection_list;
   *  false = 不装配;缺省启用(零业务) */
  connectionsRegistry?: false
  /** 知识包底座(runtime-knowledge 式):加载 dirs 下的 pack.json;只读三工具
   *  knowledge_list / knowledge_search / knowledge_read;false/缺省 = 不装配 */
  knowledge?: { dirs?: string[] } | false
  /** 站内信底座(AutoManus 参考):持久化通知 + 未读/已读;系统通知走瞬时通道不落盘;
   *  模型只读 notification_list;false = 不装配;缺省启用(零业务) */
  notifications?: false
  /** Persona 硬规则底座(OpenWorker 参考):内置 default/ops/analyst,可加载 dirs 下
   *  persona.json;当前 persona 持久化,仅宿主/UI 可切换;false = 不装配;缺省启用 */
  persona?: { id?: string; dirs?: string[] } | false
  /** Skill 能力登记底座(星轨 skills-manifest 数据模型对齐):预置能力加载 dirs 下
   *  skill.json;登记表持久化 <stateDir>/skills.json;创建/安装/发布/启停仅宿主/UI
   *  (面板写端点),模型只读 skills_list;false = 不装配;缺省启用(零业务) */
  skills?: { dirs?: string[] } | false
  /** 网络钩子(入站+出站):订阅/签名/重试/死信;false = 不装配;缺省启用(零业务) */
  webhooks?: false
  /** 业务洞察底座(信号+规则→洞察);false = 不装配;缺省启用(零业务) */
  insights?: false
  /** 上下文自动压缩(对齐 OpenWorker coworker.compaction):outbound 视图逼近上下文
   *  上限时,旧段替换为「LLM 结构化摘要 + 代码机械提取的状态」,逐字尾段与全部用户
   *  消息保留;canonical/持久 transcript 永不改动(只压发往模型的部分)。
   *  summarizer 由宿主注入 provider/model;缺省或摘要失败 → 无 LLM 的 trim 兜底;
   *  thresholdPct/capTokens/contextWindow/keepRecentFraction 注入触发数学
   *  (缺省 0.8 / 250k / 128k / 0.25);false = 不装配;缺省启用(零业务 ——
   *  何时压缩、用何模型均由宿主/引擎决定,AI 仅持只读 compaction_status) */
  compaction?: {
    summarizer?: SpanSummarizer
    thresholdPct?: number
    capTokens?: number
    contextWindow?: number
    keepRecentFraction?: number
  } | false
}

export interface CliApp extends DurableApp {
  readonly brand: typeof ADVENTURE_RETAIL_BRAND
  readonly stateDir: string
  readonly panelDir: string
  readonly consolePort: number
  /** 自治写名单(capability + dataDelivery + 宿主注入的合成结果);code 壳据此复刻 autonomy 红线 */
  readonly writeTools: readonly string[]
  /** 自治模式(observe/draft/act) */
  readonly autonomyMode: AutonomyMode
  readonly consoleToken?: string
  readonly capability: CapabilityRuntime
  readonly approval: ApprovalAudit
  /** durable 任务队列(任务管理一级模块数据源);taskQueue:false 时缺省 */
  readonly taskQueue?: TaskQueueService
  /** durable 消息网关(频道一级模块数据源:目录/收件箱/水位线);messageGateway:false 时缺省 */
  readonly messageGateway?: MessageGateway
  /** durable 审批闸门(外发消息待审队列数据源);draftGate:false 时缺省 */
  readonly draftGate?: DraftGate
  /** durable 数据下达(manifest 增量同步 + 本地仓 datastore);dataDelivery:false 时缺省 */
  readonly dataDelivery?: DataDelivery
  /** durable 任务清单(Progress 面板数据源);progressList:false 时缺省 */
  readonly progressList?: ProgressList
  /** durable 请求闸门(抑制 ask_user 打断 + 无人值守开关);requestBroker:false 时缺省 */
  readonly requestBroker?: RequestBroker
  /** durable 会话级沙箱授权分级(workspace 隐式根 + extra 显式根);sessionRoots:false 时缺省 */
  readonly sessionRoots?: SessionRootsService
  /** durable 协作工作板(journal/board/selfwake 协作视图);collabBoard:false 时缺省 */
  readonly collabBoard?: CollabBoard
  /** durable 业务清单(业务线/状态/阶段/主责/KPI;面板「业务清单」数据源);businessRegistry:false 时缺省 */
  readonly business?: BusinessRegistry
  /** durable 连接(账号/渠道/数据源接入状态 + 健康度;面板「连接」数据源);connectionsRegistry:false 时缺省 */
  readonly connections?: ConnectionsRegistry
  /** 知识包底座(只读检索);knowledge:false/缺省时缺省 */
  readonly knowledge?: KnowledgeRuntime
  /** 站内信(持久化通知箱);notifications:false 时缺省 */
  readonly notifications?: NotificationCenter
  /** Persona 硬规则(当前 persona + 规则清单);persona:false 时缺省 */
  readonly persona?: PersonaRuntime
  /** Skill 能力登记(清单/启停/创建/安装/发布);skills:false 时缺省 */
  readonly skills?: SkillsRuntime
  /** 网络钩子(订阅/投递/入站验签);webhooks:false 时缺省 */
  readonly webhooks?: WebhookGateway
  /** 业务洞察(阈值/趋势/停滞/断更);insights:false 时缺省 */
  readonly insights?: InsightEngine
  /** durable 上下文自动压缩(outbound 视图投影 + 只读状态);compaction:false 时缺省 */
  readonly compaction?: Compaction
  /** durable 人机协作升级(v5 吸收点 16:Escalation 双触发不中断 + 双向通知) */
  readonly escalation: Escalation
  /** durable 控制台投影(M3):pi-web 面板 + /api 只读投影 + SSE */
  readonly console: DurableConsole
  close(): Promise<void>
}

/** CRM-3 scan 执行器:instructions 含 [draft_scan:<kind>] 标记的任务到期时触发审批闸门
 *  扫描(生成待审草稿);无标记任务委派宿主 executor(未配置则空跑)。
 *  零业务红线:底座只解析标记调 scan(kind),生成什么由插件生成器决定。 */
function createScanExecutor(gate: DraftGate | undefined, next?: TaskExecutor): TaskExecutor {
  return async (task, run) => {
    const marker = /\[draft_scan:([A-Za-z0-9._-]+)\]/.exec(task.instructions)
    if (marker) {
      if (!gate) return { status: 'error', error: 'draft_scan 任务需要审批闸门(draftGate 未装配)' }
      try {
        const drafts = await gate.scan(marker[1]!)
        return { status: 'ok', output: `draft_scan:${marker[1]} 生成 ${drafts.length} 条待审草稿` }
      } catch (error) {
        return { status: 'error', error: `draft_scan:${marker[1]} 失败:${String(error)}` }
      }
    }
    return next ? next(task, run) : { status: 'ok', output: '(未配置执行器,空跑)' }
  }
}

/** 品牌客户端装配(durable 新核):JSONL 先落盘、重开续跑、requestId 幂等(PLAN-v3 M1)。
 *  选项 A:本函数为唯一装配处,WebUI 入口(brand-main)与 code 入口(cli-main)共用。 */
export async function createCliApp(opts: CliAppOptions = {}): Promise<CliApp> {
  const stateDir = (opts.stateDir ?? envStr(process.env.PI_KERNEL_STATE_DIR) ?? '.pi-kernel-state').replaceAll('\\', '/')
  const baseUrl = opts.model?.baseUrl ?? envStr(process.env.AR_MODEL_BASE_URL)
  const modelName = opts.model?.model ?? envStr(process.env.AR_MODEL_NAME)
  const apiKey = opts.model?.apiKey ?? envStr(process.env.AR_MODEL_API_KEY)
  const model = baseUrl && modelName ? { baseUrl, model: modelName, ...(apiKey ? { apiKey } : {}) } : undefined
  const consolePort = opts.consolePort ?? num(process.env.AR_CONSOLE_PORT) ?? 8900
  const consoleToken = envStr(opts.consoleToken ?? process.env.AR_CONSOLE_TOKEN)
  // 面板目录:优先 panel-next 构建产物(需先 npm run build);缺失时回退旧 panel
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  const nextPanelDist = join(repoRoot, 'panel-next', 'dist')
  const panelDir = (existsSync(join(nextPanelDist, 'index.html')) ? nextPanelDist : join(repoRoot, 'panel')).replaceAll('\\', '/')
  const budgetTokensPerDay = opts.budgetTokensPerDay ?? num(process.env.AR_TOKEN_BUDGET) ?? 0
  const autonomy = opts.autonomyMode ?? autonomyMode(process.env.AR_AUTONOMY)
  const capability = createCapabilityRuntime({
    stateDir,
    budgetTokensPerDay,
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
  })
  const approval = createApprovalAudit({
    stateDir,
    ...(opts.approvalUI ? { ui: opts.approvalUI } : {}),
    ...(opts.headlessApproval ? { headless: opts.headlessApproval } : {}),
  })
  // 数据下达(模块③):事件发布到 DataBus topic 'data.delivery.<pack>',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达 renderer。
  // 底座零业务红线:缺省空源,真实数据源由宿主注入 sources 覆盖。
  const dataDeliveryFetch = (opts.dataDelivery === false ? undefined : opts.dataDelivery?.fetchImpl) ?? opts.fetchImpl
  const dataDelivery = opts.dataDelivery === false ? undefined : createDataDelivery({
    stateDir,
    ...(opts.dataDelivery?.sources ? { sources: opts.dataDelivery.sources } : {}),
    ...(dataDeliveryFetch ? { fetchImpl: dataDeliveryFetch } : {}),
    onEvent: (event) => capability.dataBus.publish(`data.delivery.${event.pack}`, event),
  })
  // 审批闸门(PK-1):事件发布到 DataBus topic 'draft.gate',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达 renderer。
  // 底座零业务红线:缺省 outbox MOCK 落盘投递,真实通道(SMTP 等)由宿主注入 deliverer。
  // (创建先于 CRM 与任务队列:CRM-1 首触草稿入闸 + scan 执行器闭包引用本闸门。)
  // 邮件全链(P1-⑦):配置 opts.mailer 时,草稿投递自动接 SMTP/MOCK 传输(consentGranted 决定)。
  const mailerTransport = opts.mailer
    ? createMailerTransport({
        smtp: opts.mailer.smtp,
        consentGranted: opts.mailer.consentGranted,
        subjectPrefix: opts.mailer.subjectPrefix,
        outboxDir: opts.mailer.outboxDir ?? `${stateDir}/outbox`,
        logger: (level, message) => console.log(`[mailer][${level}] ${message}`),
      })
    : undefined
  const draftGate = opts.draftGate === false ? undefined : createDraftGate({
    stateDir,
    deliverer:
      opts.draftGate?.deliverer ??
      (mailerTransport ? createDraftDeliverer(mailerTransport.deliver) : createOutboxDeliverer(stateDir)),
    ...(opts.draftGate?.ttlMs !== undefined ? { ttlMs: opts.draftGate.ttlMs } : {}),
    onEvent: (event) => capability.dataBus.publish('draft.gate', event),
  })
  // 知识包底座(runtime-knowledge 式):只读加载,零业务;dirs 由宿主指定。
  const knowledge = opts.knowledge === undefined || opts.knowledge === false
    ? undefined
    : createKnowledgeRuntime({
        dirs: opts.knowledge.dirs ?? [],
        logger: (level, message) => console.log(`[knowledge][${level}] ${message}`),
      })
  // 站内信(持久化) + 系统通知(瞬时):两者分离;系统通知只进 dataBus,不落盘。
  const notifications = opts.notifications === false ? undefined : createNotificationCenter({
    stateDir,
    onSystem: (event) => capability.dataBus.publish('notification.system', event),
    onEvent: (event) => capability.dataBus.publish('notification.inapp', event),
  })
  // Persona 硬规则(OpenWorker 参考):切换仅宿主/UI;模型只读 persona_list。
  const persona = opts.persona === false ? undefined : createPersonaRuntime({
    stateDir,
    ...(opts.persona?.id ? { initialId: opts.persona.id } : {}),
    ...(opts.persona?.dirs ? { dirs: opts.persona.dirs } : {}),
    logger: (level, message) => console.log(`[persona][${level}] ${message}`),
  })
  // Skill 能力登记(星轨 skills-manifest 对齐):创建/安装/发布/启停仅宿主/UI;模型只读 skills_list。
  const skills = opts.skills === false ? undefined : createSkillsRuntime({
    stateDir,
    ...(opts.skills?.dirs ? { dirs: opts.skills.dirs } : {}),
    logger: (level, message) => console.log(`[skills][${level}] ${message}`),
  })
  // 网络钩子:出站订阅 + 入站验签;入站事件交给宿主映射(消息→网关 / 任务→队列)。
  const webhooks = opts.webhooks === false ? undefined : createWebhookGateway({
    stateDir,
    logger: (level, message) => console.log(`[webhook][${level}] ${message}`),
    onInbound: (source, event) => {
      const kind = String(event.kind ?? '')
      if (kind === 'message' && messageGateway) {
        messageGateway.simulateInbound(
          String(event.channel ?? 'whatsapp'),
          String(event.text ?? ''),
          typeof event.peer === 'string' ? event.peer : undefined,
        )
      } else if (kind === 'task' && taskQueue) {
        taskQueue.create({
          title: String(event.title ?? 'Webhook 任务'),
          instructions: String(event.instructions ?? `[webhook:${source}]`),
          createdBy: 'host',
        })
      }
    },
  })
  if (webhooks) {
    capability.dataBus.subscribe('notification.inapp', (event) => webhooks.publish('notification.inapp', event))
    capability.dataBus.subscribe('channels.inbox', (event) => webhooks.publish('message.inbound', event))
    capability.dataBus.subscribe('draft.gate', (event) => webhooks.publish('approval.event', event))
    capability.dataBus.subscribe('task.queue', (event) => webhooks.publish('task.event', event))
  }
  // 业务洞察:只做信号→规则→洞察;业务注入信号与规则,底座不解释业务。
  const insights = opts.insights === false ? undefined : createInsightEngine({
    stateDir,
    logger: (level, message) => console.log(`[insight][${level}] ${message}`),
  })
  const writeTools = [
    ...capability.writeTools,
    ...(dataDelivery ? ['data_sync'] : []),
    ...(opts.writeTools ?? []),
  ]
  const autonomyExtension = createAutonomyExtension({
    mode: autonomy,
    writeTools,
    approval: approval.gate,
  })
  // 任务队列(任务管理一级模块):事件发布到 DataBus topic 'task.queue',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达 renderer,零新传输代码。
  // executor 恒为 scan 执行器包装(CRM-3):[draft_scan:<kind>] 任务到期触发闸门扫描,
  // 其余任务委派宿主 executor;宿主执行器(v2.5.3)= 提交 durable 会话走 agent(仅当配置真模型;
  // faux 环境维持空跑——诚实口径,模型通道见 README)。app 晚绑定(执行发生在装配后)。
  let durableAppRef: { root: DurableApp['root'] } | undefined
  const hostExecutor: TaskExecutor = async (task, run) => {
    if (!durableAppRef) return { status: 'error', error: '内核未就绪(装配未完成)' }
    const sub = await durableAppRef.root.submit(
      { type: 'input', content: `[task:${task.id}] ${task.instructions}`, requestId: run.runId },
      BACKGROUND_CONTEXT,
    )
    const settled = await sub.wait(BACKGROUND_CONTEXT)
    if (settled.status !== 'done') {
      return { status: 'error', error: `回合未完成:${settled.status}(检查模型通道)` }
    }
    const page = await durableAppRef.root.entries({ order: 'ascending' }, 500, undefined, BACKGROUND_CONTEXT)
    const text = extractAssistantText(page.items)
    return { status: 'ok', output: text.length > 0 ? text.slice(0, 500) : '(回合完成,无文本回复)' }
  }
  const taskQueue = opts.taskQueue === false ? undefined : createTaskQueue({
    stateDir,
    executor: createScanExecutor(draftGate, opts.taskQueue?.executor ?? (model ? hostExecutor : undefined)),
    ...(opts.taskQueue?.intervalMs !== undefined ? { intervalMs: opts.taskQueue.intervalMs } : {}),
    onEvent: (event) => capability.dataBus.publish('task.queue', event),
  })
  // 消息网关(频道一级模块):事件发布到 DataBus topic 'channels.inbox',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达 renderer。
  // 底座零业务红线:缺省三平台 mock 占位,真实渠道由宿主注入 channels 覆盖。
  const messageGateway = opts.messageGateway === false ? undefined : createMessageGateway({
    stateDir,
    ...(opts.messageGateway?.channels ? { channels: opts.messageGateway.channels } : {}),
    onEvent: (event) => capability.dataBus.publish('channels.inbox', event),
  })
  // 人机协作升级(v5 吸收点 16:双触发不中断 + 双向通知):事件发布到 DataBus topic
  // 'escalation',经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达 renderer。
  // 底座零业务红线:无预置触发条件,触发语义(要求人工/超知识库等)由插件注入;
  // escalate 不入自治写名单 —— 升级是安全阀方向,拦截反而妨碍人机交接。
  const escalation = createEscalation({
    stateDir,
    onEvent: (event) => capability.dataBus.publish('escalation', event),
  })
  // 任务清单(P1:任务拆解/清单/目标):事件发布到 DataBus topic 'progress.list',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达 renderer。
  // 底座零业务红线:清单内容与目标由调用方注入,底座只做校验(至多一个 in_progress)+ 持久化。
  const progressList = opts.progressList === false ? undefined : createProgressList({
    stateDir,
    onEvent: (event) => capability.dataBus.publish('progress.list', event),
  })
  // 请求闸门(P2:抑制 ask_user 打断):事件发布到 DataBus topic 'request.broker',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达 renderer。
  // 底座零业务红线:请求类型语义由插件解释;无人值守开关仅宿主/UI 可写(不作模型工具)。
  const requestBroker = opts.requestBroker === false ? undefined : createRequestBroker({
    stateDir,
    onEvent: (event) => capability.dataBus.publish('request.broker', event),
  })
  // 会话级沙箱授权分级(P3):事件发布到 DataBus topic 'session.roots',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达 renderer。
  // 底座零业务红线:workspace 落点与 extra 根内容由宿主注入;扩权写仅宿主/UI(不作模型工具)。
  const sessionRoots = opts.sessionRoots === false ? undefined : createSessionRoots({
    stateDir,
    ...(opts.sessionRoots?.workspaceRoot ? { workspaceRoot: opts.sessionRoots.workspaceRoot } : {}),
    onEvent: (event) => capability.dataBus.publish('session.roots', event),
  })
  // 业务清单(OpenWorker 对齐):事件发布到 DataBus topic 'business.registry',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达「业务清单」面板。
  // 零业务红线:业务线内容由宿主/插件注入;写仅宿主/UI(不作模型工具),AI 只读 business_list。
  const business = opts.businessRegistry === false ? undefined : createBusinessRegistry({
    stateDir,
    onEvent: (event) => capability.dataBus.publish('business.registry', event),
  })
  // 连接(OpenWorker connections 对齐):事件发布到 DataBus topic 'connection.registry',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达「连接」面板。
  // 零业务红线:连接内容由宿主/插件注入,真实凭据不入模块(只存脱敏账号);
  // 写仅宿主/UI(不作模型工具),AI 只读 connection_list。
  const connections = opts.connectionsRegistry === false ? undefined : createConnectionsRegistry({
    stateDir,
    onEvent: (event) => capability.dataBus.publish('connection.registry', event),
  })
  // 业务清单默认留空:MIC 不自动登记业务线(按需由宿主显式调用 mic.registerBusiness)
  // 协作工作板(P4:journal/board/selfwake):事件发布到 DataBus topic 'collab.board',
  // 经 projections 既有 dataBus.subscribe('*') → SSE 广播链路直达 renderer。
  // 底座零业务红线:工作项/日志正文/指派由调用方注入;核准(approveProposals)、复核
  // (verifyItem)、认领策略(setClaimPolicy) 仅宿主/UI 可写(与 PK-1 审批闸门同向红线)。
  const collabBoard = opts.collabBoard === false ? undefined : createCollabBoard({
    stateDir,
    ...(opts.collabBoard?.baseIntervalMin !== undefined ? { baseIntervalMin: opts.collabBoard.baseIntervalMin } : {}),
    ...(opts.collabBoard?.maxIntervalMin !== undefined ? { maxIntervalMin: opts.collabBoard.maxIntervalMin } : {}),
    onEvent: (event) => capability.dataBus.publish('collab.board', event),
  })
  // 上下文自动压缩(对齐 OpenWorker coworker.compaction):只压 outbound 视图,
  // canonical/持久 transcript 永不改动(「The persisted transcript is never modified;
  // only what is sent to the model」)。事件发布到 DataBus topic 'compaction'。
  // 红线:何时压缩/用何模型均由宿主/引擎注入;AI 仅持只读 compaction_status 工具,
  // 不得自触发压缩,reset 仅宿主/UI 可调(与 PK-1 审批闸门同向)。
  const compaction = opts.compaction === false ? undefined : createCompaction({
    stateDir,
    ...(opts.compaction?.summarizer ? { summarizer: opts.compaction.summarizer } : {}),
    ...(opts.compaction?.thresholdPct !== undefined ? { thresholdPct: opts.compaction.thresholdPct } : {}),
    ...(opts.compaction?.capTokens !== undefined ? { capTokens: opts.compaction.capTokens } : {}),
    ...(opts.compaction?.contextWindow !== undefined ? { contextWindow: opts.compaction.contextWindow } : {}),
    ...(opts.compaction?.keepRecentFraction !== undefined ? { keepRecentFraction: opts.compaction.keepRecentFraction } : {}),
    onEvent: (event) => capability.dataBus.publish('compaction', event),
  })
  const app = await createDurableApp({
    stateDir,
    ...(model ? { model } : {}),
    extensions: [
      capability.extension,
      approval.extension,
      autonomyExtension,
      ...(taskQueue ? [taskQueue.extension] : []),
      ...(messageGateway ? [messageGateway.extension] : []),
      ...(draftGate ? [draftGate.extension] : []),
      escalation.extension,
      ...(dataDelivery ? [dataDelivery.extension] : []),
      ...(progressList ? [progressList.extension] : []),
      ...(requestBroker ? [requestBroker.extension] : []),
      ...(sessionRoots ? [sessionRoots.extension] : []),
      ...(business ? [business.extension] : []),
      ...(connections ? [connections.extension] : []),
      ...(knowledge ? [knowledge.extension] : []),
      ...(notifications ? [notifications.extension] : []),
      ...(persona ? [persona.extension] : []),
      ...(skills ? [skills.extension] : []),
      ...(webhooks ? [webhooks.extension] : []),
      ...(insights ? [insights.extension] : []),
      ...(collabBoard ? [collabBoard.extension] : []),
      ...(compaction ? [compaction.extension] : []),
      ...(opts.extensions ?? []),
    ],
  })
  const closeDurable = app.close
  // v2.5 面板后端对齐:新内核能力装配(凭据/文档/产物/真实渠道)——先装后跑红线:注册先于任何 submit
  const credentials = createNativeCredentials(app.harness, { stateDir })
  const documents = createNativeDocuments(app.harness)
  const artifacts = createNativeArtifacts(app.harness, { stateDir })
  const channelsReal = createNativeChannels(app.harness, {
    providers: [new WhatsAppProvider(), new TelegramProvider(), new SlackProvider()],
    ...(approval ? { gate: approval.gate } : {}),
  })
  for (const extension of [credentials.extension, documents.extension, artifacts.extension, channelsReal.extension]) {
    app.registry.install(extension)
  }
  // v2.6 Codemode 工具面:code_mode(写操作,过同一审批闸)
  const codemodeTool = opts.codemode === false ? undefined : defineCodemodeTool({ gate: approval.gate })
  if (codemodeTool) app.registry.install(codemodeTool)
  // v2.7 Amazon SP-API 连接器(env 四件套齐才装配;缺任一 = 诚实降级 undefined)
  const amazonSpApi = createAmazonSpApiIfConfigured({ gate: approval.gate })
  if (amazonSpApi) app.registry.install(amazonSpApi.extension)
  // v2.7 Walmart Marketplace API 连接器(env 两件套齐才装配;同款诚实降级)
  const walmartApi = createWalmartApiIfConfigured({ gate: approval.gate })
  if (walmartApi) app.registry.install(walmartApi.extension)
  // v2.5.2 真实渠道 webhook 入站:验签→归一→编排(密钥经 env;未配置 = 端点 501 诚实)
  const channelInbound = messageGateway
    ? createChannelInboundRouter({ gateway: messageGateway, autoTask: process.env.AR_CHANNEL_AUTOTASK === '1' })
    : undefined
  const channelWebhooks = channelInbound
    ? createChannelWebhookHandler({
        router: channelInbound,
        ...(process.env.SLACK_SIGNING_SECRET ? { slackSigningSecret: process.env.SLACK_SIGNING_SECRET } : {}),
        ...(process.env.WHATSAPP_APP_SECRET ? { whatsappAppSecret: process.env.WHATSAPP_APP_SECRET } : {}),
        ...(process.env.WHATSAPP_VERIFY_TOKEN ? { whatsappVerifyToken: process.env.WHATSAPP_VERIFY_TOKEN } : {}),
      })
    : undefined
  const consoleServer = await createDurableConsole(
    {
      ...app,
      stateDir,
      capability,
      ...(credentials ? { credentials } : {}),
      ...(documents ? { documents } : {}),
      ...(artifacts ? { artifacts } : {}),
      ...(channelsReal ? { channelsReal } : {}),
      ...(channelWebhooks ? { channelWebhooks } : {}),
      ...(draftGate ? { draftGate } : {}),
      ...(messageGateway ? { messageGateway } : {}),
      ...(taskQueue ? { taskQueue } : {}),
      ...(dataDelivery ? { dataDelivery } : {}),
      ...(progressList ? { progressList } : {}),
      ...(requestBroker ? { requestBroker } : {}),
      ...(sessionRoots ? { sessionRoots } : {}),
      ...(business ? { business } : {}),
      ...(connections ? { connections } : {}),
      ...(collabBoard ? { collabBoard } : {}),
      ...(compaction ? { compaction } : {}),
      ...(knowledge ? { knowledge } : {}),
      ...(notifications ? { notifications } : {}),
      ...(persona ? { persona } : {}),
      ...(skills ? { skills } : {}),
      ...(webhooks ? { webhooks } : {}),
      ...(insights ? { insights } : {}),
    },
    {
      port: consolePort,
      panelDir,
      ...(consoleToken ? { token: consoleToken } : {}),
    },
  )
  taskQueue?.start()
  return {
    ...app,
    brand: ADVENTURE_RETAIL_BRAND,
    stateDir,
    panelDir,
    consolePort: consoleServer.port,
    writeTools,
    autonomyMode: autonomy,
    console: consoleServer,
    capability,
    approval,
    ...(taskQueue ? { taskQueue } : {}),
    ...(messageGateway ? { messageGateway } : {}),
    ...(draftGate ? { draftGate } : {}),
    ...(dataDelivery ? { dataDelivery } : {}),
    ...(progressList ? { progressList } : {}),
    ...(requestBroker ? { requestBroker } : {}),
    ...(sessionRoots ? { sessionRoots } : {}),
    ...(business ? { business } : {}),
    ...(connections ? { connections } : {}),
    ...(knowledge ? { knowledge } : {}),
    ...(notifications ? { notifications } : {}),
    ...(persona ? { persona } : {}),
    ...(skills ? { skills } : {}),
    ...(webhooks ? { webhooks } : {}),
    ...(insights ? { insights } : {}),
    ...(collabBoard ? { collabBoard } : {}),
    ...(compaction ? { compaction } : {}),
    escalation,
    ...(consoleToken ? { consoleToken } : {}),
    async close() {
      taskQueue?.stop()
      await consoleServer.close()
      await closeDurable()
    },
  }
}

