// durable/projections.ts — durable 控制台投影(PLAN-v3 M3)。
// UI 即事件投影:面板不持有状态,端点都是 harness/storage/能力账本的只读投影。
// 路由与鉴权模式沿用 legacy web-console(panel 静态 + Bearer/access_token),
// 数据源全部切换为 durable 原语(watchEvents / inspect / usage / scanConversations)。
// 契约对齐 pi-web 标准件(panel/pi-web.js):
//   GET  /events?topics=<t1,t2>   SSE 事件流(AgentEvent 桥 + 数据总线桥)
//   GET  /health                   健康探针(免鉴权)
//   GET  /api/metrics              能力 token 用量(capability 账本;未装 = 诚实零值)
//   GET  /api/approval             审批队列(审计尾部投影;同步闸门无 pending)
//   POST /api/approval/<seq>/approve|reject → 501(审批在工具执行同步闸门内完成)
//   GET  /api/drafts?status=       待审草稿队列(draft-gate 投影;未装 = 空队列)
//   POST /api/drafts/<id>/approve|reject|edit|deliver → 草稿人工决策(UI 专用,AI 不经此)
//   GET  /api/tasks                live tasks + submissions(inspect 投影)
//   GET  /api/overview             汇总(会话/任务/模型用量/工具清单)
//   GET  /api/sessions             会话清单(scanConversations 投影)
//   GET  /api/sessions/:id?tail=   会话尾部条目(entries 投影)
//   GET  /api/credentials          凭据脱敏清单(v2.5;未装 = 诚实降级)
//   GET  /api/documents            文档清单(v2.5;未装 = 诚实降级)
//   GET  /api/documents/:id        文档全文(404 = 未找到)
//   GET  /api/artifacts            产物台账(v2.5;未装 = 诚实降级)
//   GET  /api/artifacts/:id        产物读回(截断标注)
//   GET  /api/channels-real        真实渠道 provider 状态(v2.3 channels-native;未装 = 诚实降级)
//   GET  /api/providers            供应商 env-key 发现 + 当前模型(v2.6)
//   POST /api/model                模型热切换(host/UI;{ modelId })
//   POST /api/chat                 面板对话发送(host/UI;{ text } → durable 会话回合,写工具过审批闸)
//   GET  /api/drafts/:id/preview   PK-5 预览沙盒(渲染全文 + 缺失占位符,纯只读)
//   GET  /api/collab/boards/:id    协作工作板视图(items+digest+journal;未装 = 诚实降级)
//   GET  /api/collab/selfwake?sessionId= 自唤醒节拍状态(未装 = 诚实降级)
//   PUT  /api/collab/boards/:id/claim-policy  认领策略(宿主/UI;未装配 = 501)
//   POST /api/collab/boards/:id/approve       核准提议建项(宿主/UI;未装配 = 501)
//   POST /api/collab/items/:id/verify         复核落定 done|reject(宿主/UI;未装配 = 501)
//   GET  /api/compaction?sessionId=&contextWindow= 上下文压缩状态(outbound 投影;未装 = 诚实降级)
//   POST /api/compaction/compact|reset        501(压缩为宿主/引擎策略,AI/UI 均不得绕过)

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { amazonSpApiEnvStatus } from './amazon-spapi-native.ts'
import { walmartApiEnvStatus } from './walmart-api-native.ts'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import {
  watchEvents,
  type AgentEventStream,
  type EntryRecord,
  type UsageState,
} from '@earendil-works/pi-durable'
import type { DurableApp } from './app.ts'
import type { CapabilityMetricsSnapshot } from '../extensions/capability-runtime.ts'
import type { DraftItem, DraftStatus } from './draft-gate.ts'
import type { ProgressSnapshot } from './progress-list.ts'
import type { BrokerRequest, RequestStatus } from './request-broker.ts'
import type { SessionRoot } from './session-roots.ts'
import type {
  BoardDigest,
  BoardItem,
  ClaimPolicy,
  JournalEntry,
  JournalKind,
  SelfwakeState,
} from './collab-board.ts'
import { KEEP_RECENT_FRACTION, triggerTokens, type CompactionStateDict } from './compaction.ts'
import { discoverEnvProviders } from '../kernel/core/provider-discovery.ts'
import type { BusinessSnapshot } from './business-registry.ts'
import type { InboxMessage } from './message-gateway.ts'
import type { InAppNotification, NotificationSnapshot } from './notification-center.ts'
import type { ConnectionKind, ConnectionStatus, ConnectionsSnapshot } from './connections-registry.ts'
import type { QueuedTask } from './task-queue.ts'

// ---------------------------------------------------------------------------
// 面板静态资源(panel 路由保留:白名单防目录穿越)
// ---------------------------------------------------------------------------

const PANEL_FILES = new Set([
  'index.html',
  'pi-web.js',
  'pi-web.css',
  'echarts.min.js',
  // panel-next 构建产物(vite rollupOptions 固定文件名,无哈希)
  'assets/index.js',
  'assets/index.css',
  'icon.svg',
  'manifest.webmanifest',
  'sw.js',
])
const PANEL_FONTS = new Set([
  'WorkSans-Regular.ttf',
  'WorkSans-Bold.ttf',
  'JetBrainsMono-Regular.ttf',
  'JetBrainsMono-Bold.ttf',
])

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}

const SPA_ROUTE_PREFIXES = [
  '/automation',
  '/knowledge',
  '/abilities',
  '/skills',
  '/plugins',
  '/batch-tasks',
  '/settings',
  '/workspace',
  '/new-session',
]

function panelFile(pathname: string): string | undefined {
  if (pathname === '/' || pathname === '/index.html') return 'index.html'
  const clean = pathname.replace(/^\/+/, '')
  if (PANEL_FILES.has(clean)) return clean
  if (clean.startsWith('fonts/') && PANEL_FONTS.has(clean.slice('fonts/'.length))) return clean
  // SPA 路由深链回退：星轨风格路径（/automation、/knowledge、/abilities、/batch-tasks、/settings/*、/workspace/*、/new-session/*）→ index.html
  if (SPA_ROUTE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))) return 'index.html'
  return undefined
}

// ---------------------------------------------------------------------------
// 装配输入
// ---------------------------------------------------------------------------

/** 控制台消费的能力运行时窄接口(metrics 账本 + 数据总线),便于测试注入 */
export interface ConsoleCapabilitySource {
  readonly metrics: { snapshot(): CapabilityMetricsSnapshot }
  readonly dataBus: {
    /** 发布(M3,可选):驾驶舱 PUT 设置后广播 settings.updated 触发运行时重排;
     *  测试注入的窄 mock 可省略 */
    publish?(topic: string, payload: unknown, source?: string): { id: number } | void
    subscribe(
      pattern: string,
      handler: (message: { topic: string; payload: unknown }) => void,
    ): () => void
  }
}

/** 审批闸门窄接口(草稿队列投影 + 人工决策端点),便于测试注入 */
export interface ConsoleDraftGateSource {
  list(filter?: { status?: DraftStatus }): Promise<DraftItem[]>
  get(id: string): DraftItem | undefined
  approve(id: string, by: string): Promise<DraftItem>
  reject(id: string, by: string): Promise<DraftItem>
  edit(id: string, body: string): Promise<DraftItem>
  deliver(id: string): Promise<DraftItem>
}

/** 控制台消息网关窄接口(渠道目录 + 最近消息 + 未读数),便于测试注入。
 *  投影只输出展示字段;binding(凭据/会话)永不出服务(数据源隐藏红线)。 */
export interface ConsoleChannelSource {
  channels(): Array<{
    id: string
    brandName: string
    icon?: string
    status: 'mock' | 'configured'
    binding?: Record<string, string>
  }>
  history(channel: string, limit?: number): Array<{
    id: string
    channel: string
    direction: 'in' | 'out'
    peer: string
    text: string
    at: number
  }>
  unread(channel: string): number
  send(channel: string, text: string, peer?: string): InboxMessage
  simulateInbound(channel: string, text: string, peer?: string, files?: Array<{ name: string; data: Buffer; mime?: string }>): InboxMessage
}

/** 控制台数据下达窄接口(数据源目录),便于测试注入。
 *  投影只输出 pack 名;manifestUrl/baseUrl 不出服务(数据源隐藏红线)。 */
export interface ConsoleDataSource {
  sources(): Array<{ pack: string }>
  /** 可选:包统计(本地版本/文件数/meta 数);未实现时投影省略该字段(mock 兼容) */
  stats?(pack: string): { version?: string; files: number; meta: number }
}

/** 任务清单窄接口(P1 只读投影:任务拆解/清单/目标),便于测试注入。
 *  写(cli 的工具面)一律走模型工具 todo_write,控制台不加写端点。 */
export interface ConsoleProgressSource {
  read(): ProgressSnapshot
}

/** 请求闸门窄接口(P2):请求队列只读投影;无人值守开关为宿主/UI 写(不作模型工具)。 */
export interface ConsoleRequestSource {
  list(filter?: { status?: RequestStatus; sessionId?: string }): BrokerRequest[]
  get(id: string): BrokerRequest | undefined
  unattended(sessionId: string): boolean
  setUnattended(sessionId: string, value: boolean): void
  unattendedSessions?(): string[]
}

/** 会话级沙箱授权分级窄接口(P3):根集只读投影;扩权写(grant/revoke/级别变更)
 *  为宿主/UI 行为(不作模型工具),控制台不加写端点。 */
export interface ConsoleSessionRootsSource {
  list(sessionId: string): SessionRoot[]
  workspaceAccess(sessionId: string): 'read' | 'write'
}

/** 协作工作板窄接口(P4:对齐 OpenWorker coworker.teams / selfwake)。
 *  board 视图/日志/digest/自唤醒 只读投影;写(核准提议/复核落定/认领策略)为
 *  宿主/UI(控制台)操作 —— AI 不得自行建项/自评完成/改策略(与 PK-1 同向红线)。 */
export interface ConsoleCollabSource {
  items(boardId: string): BoardItem[]
  digest(boardId: string): BoardDigest
  journal(boardId: string, filter?: { kind?: JournalKind }): JournalEntry[]
  claimPolicy(boardId: string): ClaimPolicy
  selfwake(sessionId: string): SelfwakeState | undefined
  approveProposals(boardId: string, ids: string[], by: string): BoardItem[]
  verifyItem(id: string, decision: 'done' | 'reject', by: string, note?: string): BoardItem
  setClaimPolicy(boardId: string, policy: ClaimPolicy, by: string): ClaimPolicy
}

/** 上下文压缩窄接口(对齐 OpenWorker coworker.compaction)。
 *  只读投影:触发阈值/逐字保留预算/当前压缩状态。压缩与清除是宿主/引擎策略,
 *  控制台不提供写端点 —— AI 仅持只读 compaction_status,不得自触发压缩。 */
export interface ConsoleCompactionSource {
  state(sessionId: string): { asDict(): CompactionStateDict } | undefined
  trigger(contextWindow?: number): number
  keepTokens(contextWindow?: number): number
}

/** 业务清单窄接口(业务线/状态/阶段/主责/KPI 只读投影)。写仅宿主/UI(不作模型工具)。 */
export interface ConsoleBusinessSource {
  snapshot(): BusinessSnapshot
}
/** 站内信窄接口(持久化通知箱)。写(push/markRead)为宿主/UI;AI 只读 notification_list。 */
export interface ConsoleNotificationSource {
  snapshot(): NotificationSnapshot
  list(filter?: { unreadOnly?: boolean; type?: string; limit?: number }): InAppNotification[]
  unreadCount(): number
  markRead(id: string): InAppNotification | undefined
  markAllRead(): number
  push(input: {
    type: string
    title: string
    body?: string
    level?: 'info' | 'warn' | 'error'
    payload?: Record<string, unknown>
  }): InAppNotification
}
/** 任务队列窄接口(任务管理写入口:频道 → 任务)。写仅宿主/UI(控制台 POST),AI 走 task_* 工具。 */
export interface ConsoleTaskQueueSource {
  list(): QueuedTask[]
  create(input: { title: string; instructions: string; createdBy?: 'host' | 'agent' }): QueuedTask
  /** v2.5.3 任务管理:手动执行(runNow;失败/隔离亦可重试)与取消 */
  runNow(id: string): Promise<{ runId: string; taskId: string; status: string | null; outputSummary?: string; error?: string }>
  cancel(id: string): QueuedTask
  /** v2.6 全景:最近执行记录(新→旧) */
  runs(limit?: number): Array<{ runId: string; taskId: string; trigger: string; status: string | null; startedAt: string; outputSummary?: string; error?: string }>
}

/** 连接窄接口(账号/渠道/数据源接入状态 + 健康度只读投影)。写仅宿主/UI(控制台 POST)。 */
export interface ConsoleConnectionsSource {
  snapshot(): ConnectionsSnapshot
  upsert(input: {
    name: string
    kind?: ConnectionKind
    account?: string
    status?: ConnectionStatus
    healthy?: boolean
    scopes?: string[]
  }): unknown
}

/** AutoManus 入站闭环(验签/契约/幂等 → 建任务)。 */
export interface ConsoleAutomunasInbound {
  handle(domain: string, rawBody: string, headers: Record<string, string | string[] | undefined>): Promise<{ status: number; body: unknown }>
}
/** 洞察窄接口(信号/规则/洞察/确认)。 */
export interface ConsoleInsightSource {
  list(filter?: { includeAcked?: boolean; severity?: string }): unknown[]
  snapshot(): unknown
  addSignals(signals: Array<{ entity: string; metric: string; value: number; at?: string }>): void
  acknowledge(id: string): boolean
  rules(): unknown[]
  upsertRule(rule: unknown): unknown[]
}
/** Webhook 窄接口(订阅/投递/入站验签;密钥不回显)。 */
export interface ConsoleWebhookSource {
  list(): Array<{ id: string; url: string; topics: string[]; enabled: boolean; secretSet: boolean; createdAt: string }>
  inboundSources(): string[]
  subscribe(input: { url: string; topics: string[]; secret?: string }): unknown
  remove(id: string): boolean
  setEnabled(id: string, enabled: boolean): unknown
  deliveries(filter?: { limit?: number; status?: string }): unknown[]
  ingest(source: string, headers: Record<string, string | string[] | undefined>, rawBody: string): { ok: boolean; status: number; duplicate?: boolean; error?: string }
}
/** Persona 窄接口(当前规则只读;切换 select 为宿主/UI)。 */
export interface ConsolePersonaSource {
  active(): string
  list(): Array<{ id: string; name: string; description?: string; rules: string[] }>
  select(id: string): { id: string; name: string; rules: string[] }
}
/** Skill 能力窄接口(清单只读;启停/创建/安装/发布为宿主/UI 写操作)。 */
export interface ConsoleSkillManifest {
  name: string
  version?: string
  source?: string
  enabled?: boolean
  type?: string
  alias?: string
  description?: string
  requiresCloud?: boolean
  publishedAt?: string
}
export interface ConsoleSkillsSource {
  list(): ConsoleSkillManifest[]
  setEnabled(name: string, enabled: boolean): ConsoleSkillManifest
  create(input: { name: string; description?: string; type?: string }): ConsoleSkillManifest
  install(input: { source: string }): ConsoleSkillManifest
  publish(input: { name: string }): ConsoleSkillManifest
}

/** 知识包窄接口(只读:包/条目/检索)。 */
export interface ConsoleKnowledgeSource {
  packs(): Array<{ id: string; name: string; version: string; entries: number; integrity: 'ok' | 'mismatch'; dir: string }>
  list(packId?: string): Array<{ id: string; title: string; tags: string[]; content: string }>
  search(query: string, opts?: { packId?: string; limit?: number }): Array<{ packId: string; id: string; title: string; tags: string[]; snippet: string; score: number }>
  read(packId: string, entryId: string): { id: string; title: string; content: string } | undefined
}
/** durable 底座投影源:DurableApp + 品牌装配的补充字段 */
export interface DurableConsoleSource extends DurableApp {
  readonly stateDir: string
  /** 能力运行时;缺省时 /api/metrics 返回诚实零值 */
  readonly capability?: ConsoleCapabilitySource
  /** 审批审计文件;缺省 = <stateDir>/audit.jsonl */
  readonly auditFile?: string
  /** 审批闸门;缺省时 /api/drafts 返回空队列(enabled:false) */
  readonly draftGate?: ConsoleDraftGateSource
  /** 消息网关;缺省时 /api/channels 返回诚实降级(enabled:false) */
  readonly messageGateway?: ConsoleChannelSource
  /** 数据下达;缺省时 /api/data/sources 返回诚实降级(enabled:false) */
  readonly dataDelivery?: ConsoleDataSource
  /** 任务清单(P1);缺省时 /api/progress 返回诚实降级(enabled:false) */
  readonly progressList?: ConsoleProgressSource
  /** 请求闸门(P2);缺省时 /api/requests 返回诚实降级(enabled:false) */
  readonly requestBroker?: ConsoleRequestSource
  /** 会话级沙箱授权分级(P3);缺省时 /api/sessions/:id/roots 返回诚实降级(enabled:false) */
  readonly sessionRoots?: ConsoleSessionRootsSource
  /** 协作工作板(P4);缺省时 /api/collab/* 返回诚实降级(enabled:false)/写端点 501 */
  readonly collabBoard?: ConsoleCollabSource
  /** 上下文压缩;缺省时 /api/compaction 返回诚实降级(enabled:false) */
  readonly compaction?: ConsoleCompactionSource
  /** 业务清单;缺省时 /api/businesses 返回诚实降级(enabled:false) */
  readonly business?: ConsoleBusinessSource
  /** 连接;缺省时 /api/connections 返回诚实降级(enabled:false)、POST 501 */
  readonly connections?: ConsoleConnectionsSource
  /** 站内信;缺省时 /api/notifications 返回诚实降级(enabled:false) */
  readonly notifications?: ConsoleNotificationSource
  /** Persona;缺省时 /api/persona 返回诚实降级(enabled:false) */
  readonly persona?: ConsolePersonaSource
  /** Skill 能力;缺省时 /api/skills 返回诚实降级(enabled:false)、写端点 501 */
  readonly skills?: ConsoleSkillsSource
  /** 知识包;缺省时 /api/knowledge 返回诚实降级(enabled:false) */
  readonly knowledge?: ConsoleKnowledgeSource
  /** AutoManus 入站;未配置 secret 时缺省 */
  readonly automunasInbound?: ConsoleAutomunasInbound
  /** 洞察;缺省时 /api/insights 返回诚实降级 */
  readonly insights?: ConsoleInsightSource
  /** Webhook;缺省时 /api/webhooks 返回诚实降级 */
  readonly webhooks?: ConsoleWebhookSource
  /** 任务队列;缺省时 /api/tasks 的 queue 为空、POST /api/tasks 501 */
  readonly taskQueue?: ConsoleTaskQueueSource
  /** v2.5 凭据(脱敏清单,零密文);缺省时 /api/credentials 诚实降级 */
  readonly credentials?: Pick<import('./credentials-native.ts').NativeCredentialsService, 'list'>
  /** v2.5 文档(清单/读回);缺省时 /api/documents 诚实降级 */
  readonly documents?: Pick<import('./documents-native.ts').NativeDocumentsService, 'list' | 'get'>
  /** v2.5 产物(台账/读回);缺省时 /api/artifacts 诚实降级 */
  readonly artifacts?: Pick<import('./artifacts-native.ts').NativeArtifactsService, 'list' | 'get'>
  /** v2.5 真实渠道 provider 状态(channels-native 三渠道);缺省时 /api/channels-real 诚实降级 */
  readonly channelsReal?: Pick<import('./channels-native.ts').NativeChannelsService, 'status'>
  /** v2.5.2 真实渠道 webhook 入站(验签→归一→编排);缺省时三条 /webhooks/* 端点 501 */
  readonly channelWebhooks?: import('./channel-inbound.ts').ChannelWebhookHandler
}

export interface DurableConsoleOptions {
  /** 监听端口;0 = 系统分配(测试用);默认 8900 */
  port?: number
  /** Bearer token;未设 = 无需鉴权 */
  token?: string
  /** pi-web 静态面板目录 */
  panelDir: string
}

export interface DurableConsole {
  readonly port: number
  readonly token?: string
  close(): Promise<void>
}

// ---------------------------------------------------------------------------
// 投影辅助
// ---------------------------------------------------------------------------

function topicMatches(pattern: string, topic: string): boolean {
  if (pattern === '*' || pattern === topic) return true
  if (pattern.endsWith('.*')) return topic.startsWith(pattern.slice(0, -1))
  return false
}

/** EntryRecord.model 消息 → 单行文本预览 */
function entryText(record: EntryRecord): string {
  const parts: string[] = []
  for (const message of record.model ?? []) {
    const content = (message as { content?: unknown }).content
    if (typeof content === 'string') {
      parts.push(content)
    } else if (Array.isArray(content)) {
      for (const piece of content) {
        const text = (piece as { text?: unknown }).text
        if (typeof text === 'string') parts.push(text)
      }
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

/** UsageState 防御式汇总(字段存在才计,不依赖 Usage 精确形状) */
function usageSummary(usage: UsageState): { totalTokens: number; models: number; tools: number } {
  let totalTokens = 0
  for (const bucket of [usage.models, usage.tools] as Array<Record<string, unknown> | undefined>) {
    for (const value of Object.values(bucket ?? {})) {
      if (!value || typeof value !== 'object') continue
      const counters = value as Record<string, unknown>
      for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']) {
        const n = counters[key]
        if (typeof n === 'number' && Number.isFinite(n)) totalTokens += n
      }
    }
  }
  return {
    totalTokens,
    models: Object.keys(usage.models ?? {}).length,
    tools: Object.keys(usage.tools ?? {}).length,
  }
}

/** 审计 JSONL 尾部投影(半行/坏行跳过) */
function readAuditTail(file: string, limit = 50): unknown[] {
  if (!existsSync(file)) return []
  try {
    const lines = readFileSync(file, 'utf8').split('\n').filter((line) => line.trim().length > 0)
    return lines.slice(-limit).map((line) => {
      try {
        return JSON.parse(line) as unknown
      } catch {
        return { raw: line.slice(0, 120) }
      }
    })
  } catch {
    return []
  }
}

/** POST 请求体读取(上限 1MB;空体返回空串) */
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 1_048_576) {
        reject(new Error('body 过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** PK-5 预览:扫描渲染后正文残留的 {{var}} 占位符(renderTemplate 缺失变量降级空串,
 *  故当前恒空;字段保留以承接未来「保留占位符」渲染策略)。 */
function missingPlaceholders(text: string): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(/\{\{([^}]+)\}\}/g)) found.add(match[1]!.trim())
  return [...found]
}

// ---------------------------------------------------------------------------
// 控制台
// ---------------------------------------------------------------------------

interface SseClient {
  readonly res: ServerResponse
  readonly topics: readonly string[]
}

const ZERO_METRICS: CapabilityMetricsSnapshot = {
  requests: 0,
  tokens: 0,
  cost: 0,
  agents: 1,
  budget: { used: 0, limit: 0 },
  trend: [],
}

export async function createDurableConsole(
  app: DurableConsoleSource,
  opts: DurableConsoleOptions,
): Promise<DurableConsole> {
  const token = opts.token
  const auditFile = app.auditFile ?? join(app.stateDir, 'audit.jsonl').replaceAll('\\', '/')
  const sseClients = new Set<SseClient>()

  function broadcast(topic: string, payload: unknown): void {
    const data = JSON.stringify({ topic, payload })
    for (const client of sseClients) {
      if (!client.topics.some((pattern) => topicMatches(pattern, topic))) continue
      try {
        client.res.write(`event: bus\ndata: ${data}\n\n`)
      } catch {
        sseClients.delete(client)
      }
    }
  }

  // 数据总线桥:能力事件全量进 SSE,由各客户端按 topics 过滤
  const unsubscribeBus = app.capability?.dataBus.subscribe('*', (message) => {
    broadcast(message.topic, message.payload)
  })

  function authorized(req: IncomingMessage, url: URL): boolean {
    if (!token) return true
    if (req.headers.authorization === `Bearer ${token}`) return true
    const q = url.searchParams.get('access_token') ?? url.searchParams.get('token')
    return q === token
  }

  function sendJson(res: ServerResponse, status: number, body: unknown): void {
    const data = JSON.stringify(body)
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(data),
    })
    res.end(data)
  }

  async function handleEvents(req: IncomingMessage, url: URL, res: ServerResponse): Promise<void> {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    })
    const topics = (url.searchParams.get('topics') ?? '*')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const client: SseClient = { res, topics }
    sseClients.add(client)
    res.write(': connected\n\n')
    const heartbeat = setInterval(() => {
      try {
        res.write(': hb\n\n')
      } catch {
        /* 断连由 close 事件清理 */
      }
    }, 15_000)

    // root 会话 AgentEvent 流投影(agent/* topic)
    let stream: AgentEventStream | undefined
    try {
      stream = await watchEvents(app.harness, app.root.id, BACKGROUND_CONTEXT)
      stream.start(async (events) => {
        for (const event of events) {
          const type = (event as { type?: string }).type ?? 'event'
          broadcast(`agent/${type}`, event)
        }
      })
    } catch {
      // watchEvents 失败不致命:数据总线通道仍在
    }

    req.on('close', () => {
      clearInterval(heartbeat)
      sseClients.delete(client)
      stream?.stop()
    })
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const pathname = decodeURIComponent(url.pathname)
    const method = req.method ?? 'GET'

    // 健康探针与面板静态资源免鉴权(与 legacy 一致;API 走 token)
    if (method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { status: 'ok', brand: 'adventure-retail' })
    }
    if (method === 'GET') {
      const file = panelFile(pathname)
      if (file !== undefined) {
        const full = join(opts.panelDir, file)
        if (!existsSync(full)) return sendJson(res, 404, { error: 'panel file missing' })
        const body = readFileSync(full)
        res.writeHead(200, {
          'content-type': MIME[full.slice(full.lastIndexOf('.'))] ?? 'application/octet-stream',
          'content-length': body.byteLength,
          // 面板迭代频繁且无版本号 URL,禁用启发式缓存防止浏览器滞留旧 UI
          'cache-control': 'no-cache',
        })
        res.end(body)
        return
      }
    }

    // AutoManus 入站闭环:domain 级验签 + 契约 + 幂等 → 建任务
    if (method === 'POST' && pathname.startsWith('/webhooks/automunas/')) {
      const source = app.automunasInbound
      if (!source) return sendJson(res, 501, { error: 'AutoManus 入站未配置(AUTOMUNAS_WEBHOOK_SECRET)' })
      const domain = pathname.slice('/webhooks/automunas/'.length)
      if (!domain || domain.includes('/')) return sendJson(res, 404, { error: '缺 domain' })
      let raw = ''
      try {
        raw = await readBody(req)
      } catch {
        return sendJson(res, 413, { error: 'body 过大' })
      }
      const result = await source.handle(domain, raw, req.headers as Record<string, string | string[] | undefined>)
      return sendJson(res, result.status, result.body)
    }
    // 入站 webhook:HMAC 验签(不依赖 Bearer);通过后交给宿主 onInbound 映射
    if (method === 'POST' && pathname.startsWith('/webhooks/')) {
      const source = app.webhooks
      if (!source) return sendJson(res, 501, { error: 'webhook 未装配(webhooks:false)' })
      const name = pathname.slice('/webhooks/'.length)
      if (!name || name.includes('/')) return sendJson(res, 404, { error: 'unknown webhook source' })
      let raw = ''
      try {
        raw = await readBody(req)
      } catch {
        return sendJson(res, 413, { error: 'body 过大' })
      }
      const result = source.ingest(name, req.headers as Record<string, string | string[] | undefined>, raw)
      return sendJson(res, result.status, result.ok ? { ok: true, duplicate: Boolean(result.duplicate) } : { ok: false, error: result.error })
    }
    if (!authorized(req, url)) return sendJson(res, 401, { error: 'unauthorized' })

    if (method === 'GET' && pathname === '/events') return handleEvents(req, url, res)

    if (method === 'GET' && pathname === '/api/metrics') {
      const snapshot = app.capability?.metrics.snapshot() ?? ZERO_METRICS
      return sendJson(res, 200, snapshot)
    }

    // 任务管理写入口(仅宿主/UI):频道 → 任务。AI 走 task_* 工具,不经此端点。
    if (method === 'POST' && pathname === '/api/tasks') {
      const queue = app.taskQueue
      if (!queue) return sendJson(res, 501, { error: '任务队列未装配(taskQueue:false)' })
      let body: {
        title?: unknown
        instructions?: unknown
        createdBy?: unknown
        schedule?: { kind?: unknown; cron?: unknown; at?: unknown; timezone?: unknown }
      } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      const instructions = typeof body.instructions === 'string' ? body.instructions.trim() : ''
      if (!title || !instructions) return sendJson(res, 400, { error: 'title 与 instructions 必填' })
      const createdBy = body.createdBy === 'agent' ? 'agent' : 'host'
      // 自动化调度(v2.6):schedule 可选传入(cron/once),由 task-queue 校验并调度
      let schedule: { kind: 'once' | 'cron'; cron?: string; at?: string; timezone?: string } | undefined
      const sk = body.schedule
      if (sk && typeof sk === 'object' && (sk.kind === 'cron' || sk.kind === 'once')) {
        if (sk.kind === 'cron' && typeof sk.cron === 'string' && sk.cron.trim()) {
          schedule = { kind: 'cron', cron: sk.cron.trim() }
        } else if (sk.kind === 'once' && typeof sk.at === 'string' && sk.at.trim()) {
          schedule = { kind: 'once', at: sk.at.trim() }
        }
        if (schedule && typeof sk.timezone === 'string' && sk.timezone.trim()) schedule.timezone = sk.timezone.trim()
      }
      const task = queue.create({
        title,
        instructions,
        createdBy,
        ...(schedule ? { schedule } : {}),
      })
      return sendJson(res, 201, {
        task: { id: task.id, title: task.title, state: task.status },
        ...(task.schedule ? { schedule: task.schedule } : {}),
      })
    }

    if (method === 'GET' && pathname === '/api/tasks') {
      const inspection = await app.harness.inspect(BACKGROUND_CONTEXT)
      return sendJson(res, 200, {
        scheduling: inspection.scheduling,
        tasks: inspection.tasks.map((task) => {
          const record = task.record as Record<string, unknown>
          return {
            id: task.record.id,
            kind: typeof record.kind === 'string' ? record.kind : undefined,
            state: task.state.kind,
            // 防御式 due 透传:record.due 为字符串才输出(任务日历投影用;底座零新契约)
            ...(typeof record.due === 'string' ? { due: record.due } : {}),
          }
        }),
        submissions: inspection.submissions.map((submission) => ({ id: submission.id })),
        queue: (app.taskQueue?.list() ?? []).slice(0, 100).map((task) => ({
          id: task.id,
          title: task.title,
          state: task.status,
          ...(task.nextRunAt ? { due: task.nextRunAt } : {}),
          // 自动化口径:schedule 存在即自动化任务(cron/once),面板分区展示
          ...(task.schedule
            ? {
                schedule: {
                  kind: task.schedule.kind,
                  ...(task.schedule.kind === 'cron' ? { cron: task.schedule.cron ?? '' } : {}),
                  ...(task.schedule.kind === 'once' && task.schedule.at ? { at: task.schedule.at } : {}),
                },
              }
            : {}),
          ...(task.runCount !== undefined ? { runCount: task.runCount } : {}),
          createdBy: task.createdBy ?? 'agent',
        })),
        // 执行记录(新→旧,近 20 条):runId/触发/状态/输出摘要
        runs: (app.taskQueue?.runs(20) ?? []).map((run) => ({
          runId: run.runId,
          taskId: run.taskId,
          trigger: run.trigger,
          status: run.status,
          startedAt: run.startedAt,
          ...(run.outputSummary ? { outputSummary: run.outputSummary.slice(0, 200) } : {}),
          ...(run.error ? { error: run.error.slice(0, 200) } : {}),
        })),
      })
    }

    if (method === 'GET' && pathname === '/api/approval') {
      return sendJson(res, 200, {
        pending: [],
        recent: readAuditTail(auditFile),
      })
    }
    if (method === 'POST' && /^\/api\/approval\/.+\/(approve|reject)$/.test(pathname)) {
      // 审批在工具执行的同步闸门内完成(ApprovalGate.check),无外部裁决队列
      return sendJson(res, 501, { error: '审批经同步闸门完成,无独立裁决端点' })
    }

    // 草稿队列投影(draft-gate):GET 只读;POST 人工决策端点(仅 UI 调用,AI 不经此 —— 人工决策红线)
    if (method === 'GET' && pathname === '/api/drafts') {
      if (!app.draftGate) return sendJson(res, 200, { enabled: false, drafts: [] })
      const status = url.searchParams.get('status')
      const drafts = await app.draftGate.list(status ? { status: status as DraftStatus } : undefined)
      return sendJson(res, 200, { enabled: true, drafts })
    }
    // 模板库投影(draft-gate 草稿历史聚合,只读):按 kind+templateId 聚合使用次数/
    // 最近使用/变量键并集/最近样例 —— 模板库形态的底座通用化(无业务语义,变量即槽位)。
    if (method === 'GET' && pathname === '/api/drafts/templates') {
      if (!app.draftGate) return sendJson(res, 200, { enabled: false, templates: [] })
      const drafts = await app.draftGate.list()
      const buckets = new Map<
        string,
        {
          kind: string
          templateId: string
          uses: number
          lastAt: number
          variables: Set<string>
          sample?: { to?: string; subject?: string; body: string }
        }
      >()
      for (const draft of drafts) {
        const templateId = draft.templateId ?? '(未标注)'
        const key = `${draft.kind} ${templateId}`
        let bucket = buckets.get(key)
        if (!bucket) {
          bucket = { kind: draft.kind, templateId, uses: 0, lastAt: 0, variables: new Set() }
          buckets.set(key, bucket)
        }
        bucket.uses += 1
        if (draft.createdAt > bucket.lastAt) {
          bucket.lastAt = draft.createdAt
          bucket.sample = {
            ...(draft.rendered.to !== undefined ? { to: draft.rendered.to } : {}),
            ...(draft.rendered.subject !== undefined ? { subject: draft.rendered.subject } : {}),
            body: draft.rendered.body,
          }
        }
        for (const name of Object.keys(draft.variables)) bucket.variables.add(name)
      }
      const templates = [...buckets.values()]
        .sort((a, b) => b.lastAt - a.lastAt)
        .map((bucket) => ({
          kind: bucket.kind,
          templateId: bucket.templateId,
          uses: bucket.uses,
          lastAt: bucket.lastAt,
          variables: [...bucket.variables].sort(),
          ...(bucket.sample ? { sample: bucket.sample } : {}),
        }))
      return sendJson(res, 200, { enabled: true, templates })
    }
    // PK-5 预览沙盒(§3.2.3):草稿渲染全文 + 缺失占位符(纯只读投影;面板本地渲染,不做二次网络)。
    if (method === 'GET' && /^\/api\/drafts\/[^/]+\/preview$/.test(pathname)) {
      const gate = app.draftGate
      if (!gate) return sendJson(res, 200, { enabled: false })
      const id = decodeURIComponent(pathname.split('/')[3] as string)
      const draft = gate.get(id)
      if (!draft) return sendJson(res, 404, { error: 'draft not found' })
      const body = draft.rendered.body
      return sendJson(res, 200, {
        enabled: true,
        draft: {
          id: draft.id,
          kind: draft.kind,
          status: draft.status,
          channel: draft.rendered.channel,
          ...(draft.rendered.to !== undefined ? { to: draft.rendered.to } : {}),
          ...(draft.rendered.subject !== undefined ? { subject: draft.rendered.subject } : {}),
          body,
          missingVariables: missingPlaceholders(body),
        },
      })
    }
    if (method === 'POST' && /^\/api\/drafts\/[^/]+\/(approve|reject|edit|deliver)$/.test(pathname)) {
      if (!app.draftGate) return sendJson(res, 501, { error: 'draft gate 未装配' })
      const [, , , id, action] = pathname.split('/')
      try {
        const raw = await readBody(req)
        const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
        if (action === 'approve' || action === 'reject') {
          const by = typeof body.by === 'string' && body.by.length > 0 ? body.by : 'console'
          const draft =
            action === 'approve'
              ? await app.draftGate.approve(id, by)
              : await app.draftGate.reject(id, by)
          return sendJson(res, 200, { draft })
        }
        if (action === 'edit') {
          if (typeof body.body !== 'string' || body.body.length === 0) {
            return sendJson(res, 400, { error: 'edit 需要非空 body 字段' })
          }
          return sendJson(res, 200, { draft: await app.draftGate.edit(id, body.body) })
        }
        return sendJson(res, 200, { draft: await app.draftGate.deliver(id) })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : 'draft 操作失败' })
      }
    }

    if (method === 'GET' && pathname === '/api/sessions') {
      const page = await app.storage.scanConversations({}, 50, undefined, BACKGROUND_CONTEXT)
      const sessions = []
      for (const record of page.items) {
        let preview = '(空会话)'
        try {
          const conversation = await app.harness.conversation(record.id, BACKGROUND_CONTEXT)
          if (conversation) {
            const entries = await conversation.entries({}, 1, undefined, BACKGROUND_CONTEXT)
            const last = entries.items[0]
            if (last) preview = `${last.kind} ${entryText(last).slice(0, 120)}`.trim()
          }
        } catch {
          // 单会话投影失败不阻断清单
        }
        sessions.push({ id: record.id, preview })
      }
      return sendJson(res, 200, { sessions, hasMore: page.next !== undefined })
    }

    // 会话级沙箱授权分级投影(P3:对齐 OpenWorker coworker.roots):只读 —— 会话根集
    // (workspace 隐式 + extra 显式)与 workspace 访问级别。扩权写(grant/revoke/级别变更)
    // 为宿主/UI 行为,控制台不加写端点,AI 不得自行扩权(与审批闸门同向红线)。
    if (method === 'GET' && /^\/api\/sessions\/[^/]+\/roots$/.test(pathname)) {
      const roots = app.sessionRoots
      const sessionId = decodeURIComponent(pathname.split('/')[3] as string)
      if (!roots) return sendJson(res, 200, { enabled: false, sessionId, workspaceAccess: 'write', roots: [] })
      return sendJson(res, 200, {
        enabled: true,
        sessionId,
        workspaceAccess: roots.workspaceAccess(sessionId),
        roots: roots.list(sessionId),
      })
    }

    if (method === 'GET' && /^\/api\/sessions\/\d+$/.test(pathname)) {
      const id = Number(pathname.split('/')[3]) as Parameters<
        DurableApp['harness']['conversation']
      >[0]
      try {
        const conversation = await app.harness.conversation(id, BACKGROUND_CONTEXT)
        if (!conversation) return sendJson(res, 404, { error: 'conversation not found' })
        const tail = Math.min(Math.max(Number(url.searchParams.get('tail') ?? 20) || 20, 1), 200)
        const page = await conversation.entries({}, tail, undefined, BACKGROUND_CONTEXT)
        return sendJson(res, 200, {
          id,
          entries: page.items.map((entry) => ({
            id: entry.id,
            kind: entry.kind,
            text: entryText(entry).slice(0, 200),
          })),
        })
      } catch {
        return sendJson(res, 404, { error: 'conversation not found' })
      }
    }

    // 消息网关投影(频道一级模块):只读 —— 目录/未读/最近消息。
    // 外发与已读标记是宿主行为,控制台不加写端点;AI 外发一律走 draft-gate。
    if (method === 'GET' && pathname === '/api/channels') {
      const gateway = app.messageGateway
      if (!gateway) {
        return sendJson(res, 200, { enabled: false, channels: [], totals: { channels: 0, configured: 0, unread: 0, inbound: 0, outbound: 0 } })
      }
      const channels = gateway.channels().map((channel) => {
        const history = gateway.history(channel.id, 500)
        const inbound = history.filter((message) => message.direction === 'in').length
        const outbound = history.filter((message) => message.direction === 'out').length
        const last = history[history.length - 1]
        return {
          id: channel.id,
          brandName: channel.brandName,
          ...(channel.icon !== undefined ? { icon: channel.icon } : {}),
          status: channel.status,
          configured: Boolean(channel.binding),
          unread: gateway.unread(channel.id),
          inbound,
          outbound,
          lastAt: last ? last.at : null,
        }
      })
      const totals = {
        channels: channels.length,
        configured: channels.filter((channel) => channel.status === 'configured').length,
        unread: channels.reduce((sum, channel) => sum + channel.unread, 0),
        inbound: channels.reduce((sum, channel) => sum + channel.inbound, 0),
        outbound: channels.reduce((sum, channel) => sum + channel.outbound, 0),
      }
      return sendJson(res, 200, { enabled: true, channels, totals })
    }
    if (method === 'GET' && /^\/api\/channels\/[^/]+\/history$/.test(pathname)) {
      const gateway = app.messageGateway
      if (!gateway) return sendJson(res, 200, { enabled: false, messages: [] })
      const id = decodeURIComponent(pathname.split('/')[3] as string)
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 200)
      return sendJson(res, 200, { enabled: true, channel: id, messages: gateway.history(id, limit) })
    }
    // 网关收发入口(仅宿主/UI,演示/对接用):POST /api/channels/:id/message
    // direction=in 模拟入站,out 走 gateway.send;AI 外发一律走 draft-gate,不经此端点。
    if (method === 'POST' && /^\/api\/channels\/[^/]+\/message$/.test(pathname)) {
      const gateway = app.messageGateway
      if (!gateway) return sendJson(res, 501, { error: '消息网关未装配' })
      const channel = decodeURIComponent(pathname.split('/')[3] as string)
      let body: { text?: unknown; direction?: unknown; peer?: unknown; attachments?: unknown } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      const text = typeof body.text === 'string' ? body.text.trim() : ''
      if (!text) return sendJson(res, 400, { error: 'text 必填' })
      const rawAttachments = Array.isArray(body.attachments) ? body.attachments : []
      if (rawAttachments.length > 10) return sendJson(res, 400, { error: '附件最多 10 个' })
      if (body.direction === 'out' && rawAttachments.length > 0) {
        return sendJson(res, 400, { error: '仅入站支持附件（出站走草稿闸门）' })
      }
      const files: Array<{ name: string; data: Buffer; mime?: string }> = []
      for (const raw of rawAttachments) {
        const item = raw as { name?: unknown; base64?: unknown; mime?: unknown }
        const name = typeof item.name === 'string' ? item.name.trim() : ''
        const base64 = typeof item.base64 === 'string' ? item.base64 : ''
        if (!name || !base64) return sendJson(res, 400, { error: '附件需要 name 与 base64' })
        const data = Buffer.from(base64, 'base64')
        if (data.length === 0) return sendJson(res, 400, { error: `附件「${name}」为空或 base64 非法` })
        if (data.length > 5 * 1024 * 1024) return sendJson(res, 400, { error: `附件「${name}」超过 5MB` })
        files.push({ name, data, ...(typeof item.mime === 'string' ? { mime: item.mime } : {}) })
      }
      try {
        const message =
          body.direction === 'out'
            ? gateway.send(channel, text, typeof body.peer === 'string' ? body.peer : undefined)
            : gateway.simulateInbound(channel, text, typeof body.peer === 'string' ? body.peer : undefined, files)
        return sendJson(res, 201, { message })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '网关写入失败' })
      }
    }


    // 任务清单投影(P1:任务拆解/清单/目标,只读):写经模型工具 todo_write,控制台不加写端点。
    if (method === 'GET' && pathname === '/api/progress') {
      const list = app.progressList
      if (!list) return sendJson(res, 200, { enabled: false, todos: [] })
      return sendJson(res, 200, { enabled: true, ...list.read() })
    }

    // 请求闸门投影(P2:抑制 ask_user 打断):请求队列只读 + 无人值守会话清单。
    // 开关写(PUT)为宿主/UI 操作,AI 不得自行关闭打断(与审批闸门同向红线)。
    if (method === 'GET' && pathname === '/api/requests') {
      const broker = app.requestBroker
      if (!broker) return sendJson(res, 200, { enabled: false, requests: [], unattended: [] })
      const status = url.searchParams.get('status')
      const sessionId = url.searchParams.get('sessionId')
      return sendJson(res, 200, {
        enabled: true,
        requests: broker.list({
          ...(status ? { status: status as RequestStatus } : {}),
          ...(sessionId ? { sessionId } : {}),
        }),
        unattended: broker.unattendedSessions?.() ?? [],
      })
    }
    if (method === 'PUT' && pathname === '/api/requests/unattended') {
      const broker = app.requestBroker
      if (!broker) return sendJson(res, 501, { error: '请求闸门未装配' })
      try {
        const raw = await readBody(req)
        const body = raw ? (JSON.parse(raw) as { sessionId?: string; value?: boolean }) : {}
        const sessionId = typeof body.sessionId === 'string' && body.sessionId.length > 0 ? body.sessionId : 'default'
        broker.setUnattended(sessionId, body.value === true)
        return sendJson(res, 200, { sessionId, unattended: broker.unattended(sessionId) })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '无人值守开关更新失败' })
      }
    }

    // 协作工作板投影(P4:journal/board/selfwake,对齐 OpenWorker coworker.teams)。
    // 只读:board 视图(items+digest+journal,kind 可过滤)+ 自唤醒状态。
    // 写端点(核准提议/复核落定/认领策略)为宿主/UI(控制台)操作 —— AI 不得自行建项/
    // 自评完成/改策略(与 PK-1 审批闸门同向红线)。
    if (method === 'GET' && /^\/api\/collab\/boards\/[^/]+$/.test(pathname)) {
      const board = app.collabBoard
      const boardId = decodeURIComponent(pathname.split('/')[4] as string)
      if (!board) {
        return sendJson(res, 200, { enabled: false, boardId, claimPolicy: 'open', items: [], journal: [], digest: null })
      }
      const kind = url.searchParams.get('kind') as JournalKind | null
      return sendJson(res, 200, {
        enabled: true,
        boardId,
        claimPolicy: board.claimPolicy(boardId),
        items: board.items(boardId),
        journal: board.journal(boardId, kind ? { kind } : undefined),
        digest: board.digest(boardId),
      })
    }
    if (method === 'GET' && pathname === '/api/collab/selfwake') {
      const board = app.collabBoard
      const sessionId = url.searchParams.get('sessionId') ?? 'default'
      if (!board) return sendJson(res, 200, { enabled: false, sessionId, state: null })
      return sendJson(res, 200, { enabled: true, sessionId, state: board.selfwake(sessionId) ?? null })
    }
    if (method === 'PUT' && /^\/api\/collab\/boards\/[^/]+\/claim-policy$/.test(pathname)) {
      const board = app.collabBoard
      if (!board) return sendJson(res, 501, { error: '协作工作板未装配' })
      try {
        const boardId = decodeURIComponent(pathname.split('/')[4] as string)
        const raw = await readBody(req)
        const body = raw ? (JSON.parse(raw) as { policy?: string; by?: string }) : {}
        const policy: ClaimPolicy = body.policy === 'lead-only' ? 'lead-only' : 'open'
        const by = typeof body.by === 'string' && body.by.length > 0 ? body.by : 'host'
        return sendJson(res, 200, { boardId, claimPolicy: board.setClaimPolicy(boardId, policy, by) })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '认领策略更新失败' })
      }
    }
    if (method === 'POST' && /^\/api\/collab\/boards\/[^/]+\/approve$/.test(pathname)) {
      const board = app.collabBoard
      if (!board) return sendJson(res, 501, { error: '协作工作板未装配' })
      try {
        const boardId = decodeURIComponent(pathname.split('/')[4] as string)
        const raw = await readBody(req)
        const body = raw ? (JSON.parse(raw) as { ids?: string[]; by?: string }) : {}
        const by = typeof body.by === 'string' && body.by.length > 0 ? body.by : 'host'
        const approved = board.approveProposals(boardId, Array.isArray(body.ids) ? body.ids : [], by)
        return sendJson(res, 200, { boardId, approved })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '核准提议失败' })
      }
    }
    if (method === 'POST' && /^\/api\/collab\/items\/[^/]+\/verify$/.test(pathname)) {
      const board = app.collabBoard
      if (!board) return sendJson(res, 501, { error: '协作工作板未装配' })
      try {
        const id = decodeURIComponent(pathname.split('/')[4] as string)
        const raw = await readBody(req)
        const body = raw ? (JSON.parse(raw) as { decision?: string; by?: string; note?: string }) : {}
        const decision = body.decision === 'done' ? 'done' : 'reject'
        const by = typeof body.by === 'string' && body.by.length > 0 ? body.by : 'host'
        return sendJson(res, 200, { item: board.verifyItem(id, decision, by, body.note) })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '复核失败' })
      }
    }

    // 上下文压缩投影(对齐 OpenWorker coworker.compaction):只读 —— 触发阈值、逐字
    // 保留预算、当前压缩状态。压缩只作用于 outbound 视图,canonical/持久 transcript
    // 永不改动;何时压缩/用何模型由宿主/引擎决定,控制台不提供写端点(AI 不得自触发)。
    if (method === 'GET' && pathname === '/api/compaction') {
      const compaction = app.compaction
      const sessionId = url.searchParams.get('sessionId') ?? 'default'
      const windowRaw = Number.parseInt(url.searchParams.get('contextWindow') ?? '', 10)
      const contextWindow = Number.isFinite(windowRaw) && windowRaw > 0 ? windowRaw : undefined
      if (!compaction) {
        const trigger = triggerTokens(contextWindow)
        return sendJson(res, 200, {
          enabled: false,
          sessionId,
          triggerTokens: trigger,
          keepTokens: Math.floor(trigger * KEEP_RECENT_FRACTION),
          state: null,
        })
      }
      return sendJson(res, 200, {
        enabled: true,
        sessionId,
        triggerTokens: compaction.trigger(contextWindow),
        keepTokens: compaction.keepTokens(contextWindow),
        state: compaction.state(sessionId)?.asDict() ?? null,
      })
    }
    if (method === 'POST' && (pathname === '/api/compaction/compact' || pathname === '/api/compaction/reset')) {
      return sendJson(res, 501, { error: '压缩为宿主/引擎策略;控制台不提供写端点(AI 不得自触发压缩)' })
    }

    // 数据下达投影(数据源目录,只读):check/sync 走模型工具或宿主,控制台不加写端点。
    // 只输出 pack 名与本地统计,manifestUrl/baseUrl 不出服务(数据源隐藏红线)。
    if (method === 'GET' && pathname === '/api/data/sources') {
      const delivery = app.dataDelivery
      if (!delivery) return sendJson(res, 200, { enabled: false, sources: [] })
      const sources = delivery.sources().map((source) => {
        const stats = delivery.stats?.(source.pack)
        return {
          pack: source.pack,
          ...(stats
            ? {
                ...(stats.version !== undefined ? { version: stats.version } : {}),
                files: stats.files,
                meta: stats.meta,
              }
            : {}),
        }
      })
      return sendJson(res, 200, { enabled: true, sources })
    }

    // Walmart API 连接器状态(v2.7;诚实降级:未配置列缺失项)
    if (method === 'GET' && pathname === '/api/walmart-api') {
      const status = walmartApiEnvStatus()
      return sendJson(res, 200, {
        ...status,
        tools: status.configured
          ? ['walmart_get_price', 'walmart_set_price', 'walmart_get_inventory', 'walmart_set_inventory', 'walmart_get_orders', 'walmart_get_item']
          : [],
      })
    }    // Amazon SP-API 连接器状态(v2.7;诚实降级:未配置列缺失项)
    if (method === 'GET' && pathname === '/api/amazon-spapi') {
      const status = amazonSpApiEnvStatus()
      return sendJson(res, 200, {
        ...status,
        tools: status.configured
          ? ['amazon_get_price', 'amazon_set_price', 'amazon_get_inventory', 'amazon_set_inventory', 'amazon_get_orders', 'amazon_get_listings']
          : [],
      })
    }
    // 任务管理(宿主/UI 写):手动执行 / 取消
    if (method === 'POST' && /^\/api\/tasks\/[^/]+\/run$/.test(pathname)) {
      const queue = app.taskQueue
      if (!queue) return sendJson(res, 501, { error: '任务队列未装配(taskQueue:false)' })
      const id = decodeURIComponent(pathname.split('/')[3])
      try {
        const run = await queue.runNow(id)
        return sendJson(res, 200, {
          run: {
            runId: run.runId,
            taskId: run.taskId,
            status: run.status,
            ...(run.outputSummary ? { outputSummary: run.outputSummary } : {}),
            ...(run.error ? { error: run.error } : {}),
          },
        })
      } catch (error) {
        return sendJson(res, 404, { error: String(error instanceof Error ? error.message : error) })
      }
    }
    if (method === 'POST' && /^\/api\/tasks\/[^/]+\/cancel$/.test(pathname)) {
      const queue = app.taskQueue
      if (!queue) return sendJson(res, 501, { error: '任务队列未装配(taskQueue:false)' })
      const id = decodeURIComponent(pathname.split('/')[3])
      try {
        const task = queue.cancel(id)
        return sendJson(res, 200, { task: { id: task.id, title: task.title, state: task.status } })
      } catch (error) {
        return sendJson(res, 404, { error: String(error instanceof Error ? error.message : error) })
      }
    }
    // 渠道消息读回(宿主/UI 只读):GET /api/channels/:id/messages?limit=
    if (method === 'GET' && pathname.startsWith('/api/channels/') && pathname.endsWith('/messages')) {
      const source = app.messageGateway
      if (!source) return sendJson(res, 200, { enabled: false, messages: [] })
      const channelId = decodeURIComponent(pathname.slice('/api/channels/'.length, pathname.length - '/messages'.length))
      const limit = Math.min(Number(url.searchParams.get('limit') ?? 20) || 20, 100)
      try {
        const messages = source.history(channelId, limit)
        return sendJson(res, 200, { enabled: true, channel: channelId, messages })
      } catch {
        return sendJson(res, 404, { error: `未知渠道 ${channelId}` })
      }
    }
    // v2.5 新能力投影(零业务):凭据/文档/产物/真实渠道状态
    if (method === 'GET' && pathname === '/api/credentials') {
      const source = app.credentials
      if (!source) return sendJson(res, 200, { enabled: false, credentials: [] })
      return sendJson(res, 200, { enabled: true, credentials: await source.list() })
    }
    if (method === 'GET' && pathname === '/api/documents') {
      const source = app.documents
      if (!source) return sendJson(res, 200, { enabled: false, documents: [] })
      return sendJson(res, 200, { enabled: true, documents: await source.list() })
    }
    if (method === 'GET' && pathname.startsWith('/api/documents/')) {
      const source = app.documents
      if (!source) return sendJson(res, 200, { enabled: false })
      const id = decodeURIComponent(pathname.slice('/api/documents/'.length))
      const doc = await source.get(id)
      if (!doc) return sendJson(res, 404, { error: `未找到文档 ${id}` })
      return sendJson(res, 200, { enabled: true, document: doc })
    }
    if (method === 'GET' && pathname === '/api/artifacts') {
      const source = app.artifacts
      if (!source) return sendJson(res, 200, { enabled: false, artifacts: [] })
      return sendJson(res, 200, { enabled: true, artifacts: await source.list() })
    }
    if (method === 'GET' && pathname.startsWith('/api/artifacts/')) {
      const source = app.artifacts
      if (!source) return sendJson(res, 200, { enabled: false })
      const id = decodeURIComponent(pathname.slice('/api/artifacts/'.length))
      const rec = await source.get(id, { withText: true })
      if (!rec) return sendJson(res, 404, { error: `未找到产物 ${id}` })
      return sendJson(res, 200, { enabled: true, artifact: rec })
    }
    if (method === 'GET' && pathname === '/api/channels-real') {
      const source = app.channelsReal
      if (!source) return sendJson(res, 200, { enabled: false, channels: [] })
      return sendJson(res, 200, { enabled: true, channels: source.status() })
    }
    // v2.6 面板对话发送(host/UI 写;写工具仍过审批闸;faux 环境每回合重臂 mock 回复)
    if (method === 'POST' && pathname === '/api/chat') {
      const body = JSON.parse((await readBody(req)) || '{}') as { text?: string }
      const text = typeof body.text === 'string' ? body.text.trim() : ''
      if (!text) return sendJson(res, 400, { error: '缺 text' })
      if (app.model.provider === 'faux' && app.faux) {
        // 无模型环境:每回合重臂动态 mock(诚实标注;接真模型后此分支自然失效)
        const { fauxAssistantMessage } = await import('@earendil-works/pi-ai/providers/faux')
        app.faux.setResponses([
          fauxAssistantMessage(
            `[faux mock] 已收到:「${text.slice(0, 120)}」。当前为无模型环境的占位回复;` +
              '配置 AR_MODEL_*/DEEPSEEK_API_KEY 或启动 Magpie 后,这里就是真实智能回复。',
          ),
        ])
      }
      const sub = await app.root.submit({ type: 'input', content: text, requestId: randomUUID() }, BACKGROUND_CONTEXT)
      const settled = await sub.wait(BACKGROUND_CONTEXT)
      const conversation = await app.harness.conversation(app.root.id, BACKGROUND_CONTEXT)
      if (!conversation) return sendJson(res, 500, { error: 'root 会话缺失' })
      const page = await conversation.entries({}, 10, undefined, BACKGROUND_CONTEXT)
      // entries 返回最新在前(实测):取数组第一个有文本的 assistant 条目即最新回复
      const assistantTexts = page.items
        .filter((entry) => entry.kind === 'pi.assistant')
        .map((entry) => entryText(entry))
        .filter((t) => t.length > 0)
      const reply = assistantTexts[0] ?? ''
      return sendJson(res, 200, {
        sessionId: app.root.id,
        status: settled.status,
        reply:
          settled.status === 'done'
            ? reply
            : `(回合未完成:${settled.status}${reply ? ` — ${reply.slice(0, 200)}` : ';检查模型通道'})`,
      })
    }
    // v2.6 供应商发现 + 模型热切换(host/UI 写;模型工具不可自切)
    if (method === 'GET' && pathname === '/api/providers') {
      const scan = discoverEnvProviders()
      return sendJson(res, 200, {
        enabled: true,
        current: { provider: app.model.provider, modelId: app.model.modelId },
        discovered: scan.discovered,
        notConfigured: scan.notConfigured,
      })
    }
    if (method === 'POST' && pathname === '/api/model') {
      const body = JSON.parse((await readBody(req)) || '{}') as { modelId?: string }
      const modelId = typeof body.modelId === 'string' ? body.modelId.trim() : ''
      if (!modelId) return sendJson(res, 400, { error: '缺 modelId' })
      try {
        await app.root.configure({ model: { provider: app.model.provider, modelId } }, BACKGROUND_CONTEXT)
        return sendJson(res, 200, { enabled: true, current: { provider: app.model.provider, modelId } })
      } catch (error) {
        return sendJson(res, 500, { error: `切换失败:${String(error instanceof Error ? error.message : error)}` })
      }
    }
    // v2.5.2 真实渠道 webhook 入站(验签→归一→编排)
    if (method === 'POST' && pathname === '/webhooks/slack') {
      const source = app.channelWebhooks
      if (!source) return sendJson(res, 501, { error: '渠道 webhook 未装配' })
      const raw = await readBody(req)
      const reply = await source.slack(req.headers, raw)
      return sendJson(res, reply.status, reply.body)
    }
    if (method === 'GET' && pathname === '/webhooks/whatsapp') {
      const source = app.channelWebhooks
      if (!source) return sendJson(res, 501, { error: '渠道 webhook 未装配' })
      const query: Record<string, string> = {}
      for (const [k, v] of url.searchParams.entries()) query[k] = v
      const reply = source.whatsappVerify(query)
      return sendJson(res, reply.status, reply.body)
    }
    if (method === 'POST' && pathname === '/webhooks/whatsapp') {
      const source = app.channelWebhooks
      if (!source) return sendJson(res, 501, { error: '渠道 webhook 未装配' })
      const raw = await readBody(req)
      const reply = await source.whatsapp(req.headers, raw)
      return sendJson(res, reply.status, reply.body)
    }

    if (method === 'GET' && pathname === '/api/businesses') {
      const source = app.business
      if (!source) {
        return sendJson(res, 200, { enabled: false, lines: [], counts: { total: 0, active: 0, paused: 0, planned: 0 } })
      }
      return sendJson(res, 200, { enabled: true, ...source.snapshot() })
    }
    if (method === 'GET' && pathname === '/api/connections') {
      const source = app.connections
      if (!source) {
        return sendJson(res, 200, {
          enabled: false,
          connections: [],
          counts: { total: 0, connected: 0, pending: 0, error: 0, unconfigured: 0 },
        })
      }
      return sendJson(res, 200, { enabled: true, ...source.snapshot() })
    }

    // 连接写入口(仅宿主/UI):登记/更新连接。AI 只有只读 connection_list,不经此端点。
    if (method === 'POST' && pathname === '/api/connections') {
      const source = app.connections
      if (!source) return sendJson(res, 501, { error: '连接底座未装配(connectionsRegistry:false)' })
      let body: Record<string, unknown> = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as Record<string, unknown>
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      try {
        const connection = source.upsert({
          name: String(body.name ?? ''),
          ...(typeof body.kind === 'string' ? { kind: body.kind as ConnectionKind } : {}),
          ...(typeof body.account === 'string' ? { account: body.account } : {}),
          ...(typeof body.status === 'string' ? { status: body.status as ConnectionStatus } : {}),
          ...(typeof body.healthy === 'boolean' ? { healthy: body.healthy } : {}),
          ...(Array.isArray(body.scopes) ? { scopes: body.scopes.map(String) } : {}),
        })
        return sendJson(res, 201, { connection })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '连接写入失败' })
      }
    }
    // 站内信(持久化)投影 + 宿主/UI 写入口;系统通知走 dataBus 'notification.system'(不入库)
    if (method === 'GET' && pathname === '/api/notifications') {
      const source = app.notifications
      if (!source) {
        return sendJson(res, 200, { enabled: false, notifications: [], counts: { total: 0, unread: 0, info: 0, warn: 0, error: 0 } })
      }
      const unreadOnly = url.searchParams.get('unreadOnly') === '1' || url.searchParams.get('unreadOnly') === 'true'
      const type = url.searchParams.get('type') ?? undefined
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 200)
      return sendJson(res, 200, {
        enabled: true,
        notifications: source.list({ ...(unreadOnly ? { unreadOnly } : {}), ...(type ? { type } : {}), limit }),
        counts: source.snapshot().counts,
      })
    }
    if (method === 'POST' && pathname === '/api/notifications') {
      const source = app.notifications
      if (!source) return sendJson(res, 501, { error: '站内信未装配(notifications:false)' })
      let body: Record<string, unknown> = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as Record<string, unknown>
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      try {
        const notification = source.push({
          type: String(body.type ?? 'system'),
          title: String(body.title ?? ''),
          ...(typeof body.body === 'string' ? { body: body.body } : {}),
          ...(typeof body.level === 'string' ? { level: body.level as 'info' | 'warn' | 'error' } : {}),
          ...(body.payload && typeof body.payload === 'object' ? { payload: body.payload as Record<string, unknown> } : {}),
        })
        return sendJson(res, 201, { notification })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '站内信写入失败' })
      }
    }
    if (method === 'POST' && pathname === '/api/notifications/read-all') {
      const source = app.notifications
      if (!source) return sendJson(res, 501, { error: '站内信未装配(notifications:false)' })
      return sendJson(res, 200, { changed: source.markAllRead() })
    }
    if (method === 'POST' && /^\/api\/notifications\/[^/]+\/read$/.test(pathname)) {
      const source = app.notifications
      if (!source) return sendJson(res, 501, { error: '站内信未装配(notifications:false)' })
      const id = decodeURIComponent(pathname.split('/')[3] as string)
      const notification = source.markRead(id)
      if (!notification) return sendJson(res, 404, { error: `站内信不存在:${id}` })
      return sendJson(res, 200, { notification })
    }
    // Persona(只读投影 + 宿主/UI 切换);模型只读 persona_list,不经此端点
    if (method === 'GET' && pathname === '/api/persona') {
      const source = app.persona
      if (!source) return sendJson(res, 200, { enabled: false, active: null, personas: [] })
      return sendJson(res, 200, { enabled: true, active: source.active(), personas: source.list() })
    }
    if (method === 'PUT' && pathname === '/api/persona') {
      const source = app.persona
      if (!source) return sendJson(res, 501, { error: 'Persona 未装配(persona:false)' })
      let body: { id?: unknown } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      const id = typeof body.id === 'string' ? body.id : ''
      try {
        return sendJson(res, 200, { persona: source.select(id) })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : 'persona 切换失败' })
      }
    }

    // Skill 能力(清单只读投影;启停/创建/安装/发布为宿主/UI 写操作,模型只读 skills_list)
    if (method === 'GET' && pathname === '/api/skills') {
      const source = app.skills
      if (!source) return sendJson(res, 200, { enabled: false, skills: [] })
      return sendJson(res, 200, { enabled: true, skills: source.list() })
    }
    if (method === 'PUT' && /^\/api\/skills\/[^/]+$/.test(pathname)) {
      const source = app.skills
      if (!source) return sendJson(res, 501, { error: 'Skill 能力未装配(skills:false)' })
      const name = decodeURIComponent(pathname.split('/')[3] as string)
      let body: { enabled?: unknown } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      if (typeof body.enabled !== 'boolean') return sendJson(res, 400, { error: 'enabled 必须为布尔值' })
      try {
        return sendJson(res, 200, { enabled: true, skill: source.setEnabled(name, body.enabled) })
      } catch (error) {
        return sendJson(res, 404, { error: error instanceof Error ? error.message : 'skill 启停失败' })
      }
    }
    if (method === 'POST' && pathname === '/api/skills/create') {
      const source = app.skills
      if (!source) return sendJson(res, 501, { error: 'Skill 能力未装配(skills:false)' })
      let body: { name?: unknown; description?: unknown; type?: unknown } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      const name = typeof body.name === 'string' ? body.name : ''
      if (!name.trim()) return sendJson(res, 400, { error: 'name 不能为空' })
      try {
        return sendJson(res, 200, {
          enabled: true,
          ok: true,
          skill: source.create({
            name,
            ...(typeof body.description === 'string' && body.description.trim() ? { description: body.description } : {}),
            ...(typeof body.type === 'string' && body.type.trim() ? { type: body.type } : {}),
          }),
        })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : 'create-skill 失败' })
      }
    }
    if (method === 'POST' && pathname === '/api/skills/install') {
      const source = app.skills
      if (!source) return sendJson(res, 501, { error: 'Skill 能力未装配(skills:false)' })
      let body: { source?: unknown } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      const origin = typeof body.source === 'string' ? body.source : ''
      if (!origin.trim()) return sendJson(res, 400, { error: 'source 不能为空（manifest 路径或目录）' })
      try {
        return sendJson(res, 200, { enabled: true, ok: true, skill: source.install({ source: origin }) })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : 'install-ability 失败' })
      }
    }
    if (method === 'POST' && pathname === '/api/skills/publish') {
      const source = app.skills
      if (!source) return sendJson(res, 501, { error: 'Skill 能力未装配(skills:false)' })
      let body: { name?: unknown } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      const name = typeof body.name === 'string' ? body.name : ''
      if (!name.trim()) return sendJson(res, 400, { error: 'name 不能为空' })
      try {
        return sendJson(res, 200, { enabled: true, ok: true, skill: source.publish({ name }) })
      } catch (error) {
        return sendJson(res, 404, { error: error instanceof Error ? error.message : 'publish-ability 失败' })
      }
    }

    // 知识包(只读:包清单 / 条目 / 检索)
    if (method === 'GET' && pathname === '/api/knowledge') {
      const source = app.knowledge
      if (!source) return sendJson(res, 200, { enabled: false, packs: [], entries: [] })
      const query = url.searchParams.get('query') ?? ''
      const packId = url.searchParams.get('packId') ?? undefined
      const packs = source.packs()
      if (query) {
        return sendJson(res, 200, { enabled: true, packs, hits: source.search(query, { ...(packId ? { packId } : {}), limit: 20 }) })
      }
      return sendJson(res, 200, { enabled: true, packs, entries: source.list(packId) })
    }
    if (method === 'GET' && /^\/api\/knowledge\/[^/]+\/[^/]+$/.test(pathname)) {
      const source = app.knowledge
      if (!source) return sendJson(res, 404, { error: '知识包未装配' })
      const packId = decodeURIComponent(pathname.split('/')[3] as string)
      const entryId = decodeURIComponent(pathname.split('/')[4] as string)
      const entry = source.read(packId, entryId)
      if (!entry) return sendJson(res, 404, { error: `知识条目不存在:${packId}/${entryId}` })
      return sendJson(res, 200, { entry })
    }
    // 业务洞察(信号/规则/洞察/确认);模型只读 insight_list/insight_rules
    if (method === 'GET' && pathname === '/api/insights') {
      const source = app.insights
      if (!source) return sendJson(res, 200, { enabled: false, insights: [], counts: { total: 0, critical: 0, warn: 0, info: 0, unacked: 0 }, signals: 0, rules: 0 })
      const severity = (url.searchParams.get('severity') ?? undefined) as 'info' | 'warn' | 'critical' | undefined
      const includeAcked = url.searchParams.get('includeAcked') === '1'
      return sendJson(res, 200, { enabled: true, ...(source.snapshot() as object), insights: source.list({ includeAcked, ...(severity ? { severity } : {}) }) })
    }
    if (method === 'POST' && pathname === '/api/insights/signals') {
      const source = app.insights
      if (!source) return sendJson(res, 501, { error: '洞察未装配(insights:false)' })
      let body: { signals?: unknown; entity?: unknown; metric?: unknown; value?: unknown; at?: unknown } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      const raw = Array.isArray(body.signals) ? body.signals : [body]
      const signals = raw.map((item) => {
        const s = item as Record<string, unknown>
        return { entity: String(s.entity ?? ''), metric: String(s.metric ?? ''), value: Number(s.value), ...(typeof s.at === 'string' ? { at: s.at } : {}) }
      })
      try {
        source.addSignals(signals)
        return sendJson(res, 202, { accepted: signals.length })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '信号写入失败' })
      }
    }
    if (method === 'POST' && pathname === '/api/insights/ack') {
      const source = app.insights
      if (!source) return sendJson(res, 501, { error: '洞察未装配(insights:false)' })
      let body: { id?: unknown } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      return sendJson(res, 200, { acknowledged: source.acknowledge(typeof body.id === 'string' ? body.id : '') })
    }
    if (method === 'GET' && pathname === '/api/insights/rules') {
      const source = app.insights
      if (!source) return sendJson(res, 200, { enabled: false, rules: [] })
      return sendJson(res, 200, { enabled: true, rules: source.rules() })
    }
    if (method === 'POST' && pathname === '/api/insights/rules') {
      const source = app.insights
      if (!source) return sendJson(res, 501, { error: '洞察未装配(insights:false)' })
      let body: unknown = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}')
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      try {
        return sendJson(res, 200, { rules: source.upsertRule(body) })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '规则写入失败' })
      }
    }
    // Webhook 订阅/投递(管理面仅宿主/UI;模型只读 webhook_list)
    if (method === 'GET' && pathname === '/api/webhooks') {
      const source = app.webhooks
      if (!source) return sendJson(res, 200, { enabled: false, subscriptions: [], inboundSources: [] })
      return sendJson(res, 200, { enabled: true, subscriptions: source.list(), inboundSources: source.inboundSources() })
    }
    if (method === 'POST' && pathname === '/api/webhooks') {
      const source = app.webhooks
      if (!source) return sendJson(res, 501, { error: 'webhook 未装配(webhooks:false)' })
      let body: Record<string, unknown> = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as Record<string, unknown>
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      const url = typeof body.url === 'string' ? body.url : ''
      const topics = Array.isArray(body.topics) ? body.topics.map(String) : []
      try {
        return sendJson(res, 201, { subscription: source.subscribe({ url, topics, ...(typeof body.secret === 'string' ? { secret: body.secret } : {}) }) })
      } catch (error) {
        return sendJson(res, 400, { error: error instanceof Error ? error.message : '订阅失败' })
      }
    }
    if (method === 'GET' && pathname === '/api/webhooks/deliveries') {
      const source = app.webhooks
      if (!source) return sendJson(res, 200, { enabled: false, deliveries: [] })
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 200)
      const status = url.searchParams.get('status') ?? undefined
      return sendJson(res, 200, { enabled: true, deliveries: source.deliveries({ limit, ...(status ? { status } : {}) }) })
    }
    if (method === 'DELETE' && /^\/api\/webhooks\/[^/]+$/.test(pathname)) {
      const source = app.webhooks
      if (!source) return sendJson(res, 501, { error: 'webhook 未装配(webhooks:false)' })
      const id = decodeURIComponent(pathname.split('/')[3] as string)
      return sendJson(res, source.remove(id) ? 200 : 404, { removed: true })
    }
    if (method === 'PUT' && /^\/api\/webhooks\/[^/]+$/.test(pathname)) {
      const source = app.webhooks
      if (!source) return sendJson(res, 501, { error: 'webhook 未装配(webhooks:false)' })
      const id = decodeURIComponent(pathname.split('/')[3] as string)
      let body: { enabled?: unknown } = {}
      try {
        body = JSON.parse((await readBody(req)) || '{}') as typeof body
      } catch {
        return sendJson(res, 400, { error: '请求体不是合法 JSON' })
      }
      const updated = source.setEnabled(id, body.enabled !== false)
      return updated ? sendJson(res, 200, { subscription: updated }) : sendJson(res, 404, { error: '订阅不存在' })
    }
    if (method === 'GET' && pathname === '/api/overview') {
      const [inspection, usage, conversationPage] = await Promise.all([
        app.harness.inspect(BACKGROUND_CONTEXT),
        app.harness.usage(BACKGROUND_CONTEXT),
        app.storage.scanConversations({}, 50, undefined, BACKGROUND_CONTEXT),
      ])
      return sendJson(res, 200, {
        brand: 'adventure-retail',
        scheduling: inspection.scheduling,
        liveTasks: inspection.tasks.length,
        submissions: inspection.submissions.length,
        sessions: conversationPage.items.length,
        usage: { summary: usageSummary(usage), raw: usage },
        tools: app.registry
          .snapshot()
          .tools()
          .map((entry) => (entry.tool as { name?: string }).name ?? '?'),
      })
    }

    return sendJson(res, 404, { error: 'not found' })
  }

  const server = createServer((req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) sendJson(res, 500, { error: 'internal' })
      else res.end()
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(opts.port ?? 8900, '127.0.0.1', () => resolve())
  })
  const port = (server.address() as { port: number }).port

  return {
    port,
    ...(token ? { token } : {}),
    async close() {
      unsubscribeBus?.()
      for (const client of sseClients) {
        try {
          client.res.end()
        } catch {
          /* 已断开 */
        }
      }
      sseClients.clear()
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}






