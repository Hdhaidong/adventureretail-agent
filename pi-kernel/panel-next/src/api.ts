const TOKEN_KEY = 'ar_console_token'

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    /* ignore */
  }
}

// 面板壳注入：iframe URL 带 ?token=（每次启动随机）。启动时收进 localStorage 并清理地址栏。
if (typeof window !== 'undefined') {
  try {
    const q = new URLSearchParams(window.location.search)
    const tk = q.get('token') ?? q.get('access_token')
    if (tk) {
      setToken(tk)
      q.delete('token')
      q.delete('access_token')
      const qs = q.toString()
      window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`)
    }
  } catch {
    /* ignore */
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken()
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) }
  if (token) headers.Authorization = `Bearer ${token}`
  if (init.body) headers['Content-Type'] = 'application/json'
  const res = await fetch(path, { ...init, headers })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`)
  return data as T
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
}

export interface Overview {
  brand?: string
  sessions?: number
  tasks?: number
  drafts?: number
}

export interface TaskItem {
  id: string
  title: string
  status?: string
  createdBy?: string
}

export interface NotificationItem {
  id: string
  type: string
  title: string
  body?: string
  level: string
  createdAt: string
  readAt?: string
}

export interface Persona {
  id: string
  name?: string
  brandName?: string
  description?: string
  rules: string[]
}

export interface Insight {
  id: string
  title: string
  detail: string
  severity: string
  entity: string
  metric: string
}
export interface Business {
  id: string
  name?: string
  brandName?: string
  status?: string
  stage?: string
  owner?: string
  kpis?: Array<string | { label?: string; value?: string }>
}

export interface Channel {
  id: string
  name?: string
  brandName?: string
  status?: string
  unread?: number
  inbound?: number
  outbound?: number
  lastAt?: number | null
}

export interface InboxMessage {
  id?: string
  seq?: number
  direction?: string
  peer?: string
  text?: string
  at?: string
}

export interface Draft {
  id: string
  kind?: string
  status?: string
  channel?: string
  to?: string
  subject?: string
  body?: string
  templateId?: string
  variables?: Record<string, string>
  createdAt?: string
}

export interface KnowledgePack {
  id: string
  name?: string
  brandName?: string
  version: string
  entries: number
  integrity: string
}

export interface KnowledgeHit {
  packId: string
  id: string
  title: string
  snippet: string
  score: number
}

/* ===== 控制台接线类型（对应底座只读投影） ===== */

export interface SessionSummary {
  id: number
  preview: string
}
export interface SessionsResponse {
  sessions: SessionSummary[]
  hasMore?: boolean
}
export interface SessionEntry {
  id: string
  kind: string
  text: string
}
export interface SessionDetail {
  id: number
  entries: SessionEntry[]
}

export interface RunningTask {
  id: string
  kind?: string
  state: string
  due?: string
}
export interface QueuedTask {
  id: string
  title: string
  state: string
  due?: string
  createdBy: string
}
export interface TasksResponse {
  scheduling?: string
  tasks: RunningTask[]
  submissions: Array<{ id: string }>
  queue: QueuedTask[]
}
export interface TaskCreateResponse {
  task: { id: string; title: string; state: string }
}

export interface OverviewResponse {
  brand?: string
  scheduling?: string
  liveTasks?: number
  submissions?: number
  sessions?: number
  usage?: { summary?: Record<string, number>; raw?: unknown }
  tools?: string[]
}

export interface PersonaResponse {
  enabled: boolean
  active: string | null
  personas: Persona[]
}

export interface KnowledgeEntry {
  packId: string
  id: string
  title?: string
  updatedAt?: number
}
export interface KnowledgeResponse {
  enabled: boolean
  packs: KnowledgePack[]
  entries?: KnowledgeEntry[]
  hits?: KnowledgeHit[]
}

export interface InsightCounts {
  total?: number
  critical?: number
  warn?: number
  info?: number
  unacked?: number
}
export interface InsightsResponse {
  enabled: boolean
  insights: Insight[]
  counts?: InsightCounts
  signals?: number
  rules?: number
}
export interface DataSource {
  pack: string
  version?: string
  files?: number
  meta?: number
}
export interface DataSourcesResponse {
  enabled: boolean
  sources: DataSource[]
}

export interface ProgressResponse {
  enabled: boolean
  todos?: Array<{ id?: string; content?: string; status?: string }>
}

export interface GateRequest {
  id?: string
  sessionId?: string
  status?: string
  prompt?: string
}
export interface RequestsResponse {
  enabled: boolean
  requests: GateRequest[]
  unattended: string[]
}

export interface NotificationsResponse {
  enabled: boolean
  notifications: NotificationItem[]
  counts: Record<string, number>
}

export interface Connection {
  id: string
  name?: string
  kind?: string
  account?: string
  status?: string
  healthy?: boolean
  scopes?: string[]
}
export interface ConnectionsResponse {
  enabled: boolean
  connections: Connection[]
  counts?: Record<string, number>
}

export interface CompactionResponse {
  enabled: boolean
  sessionId: string
  triggerTokens: number
  keepTokens: number
  state: unknown
}

/* ===== Skill 能力投影（/api/skills，对齐星轨 skills-manifest 数据模型） ===== */

export interface SkillManifest {
  name: string
  version?: string
  source?: string
  enabled?: boolean
  type?: string
  alias?: string
  description?: string
  requiresCloud?: boolean
}

export interface SkillsResponse {
  enabled: boolean
  skills: SkillManifest[]
}

export interface SkillActionResponse {
  enabled: boolean
  skill?: SkillManifest
  ok?: boolean
}

/* ===== 邮件投影（/api/drafts 草稿闸门 + /api/drafts/templates 模板库 + /api/channels 渠道） ===== */

export interface DraftsResponse {
  enabled: boolean
  drafts: Draft[]
}

export interface DraftTemplate {
  kind: string
  templateId: string
  uses: number
  lastAt: number
  variables: string[]
  sample?: { to?: string; subject?: string; body: string }
}

export interface TemplatesResponse {
  enabled: boolean
  templates: DraftTemplate[]
}

export interface ChannelSummary {
  id: string
  brandName?: string
  status: string
  configured: boolean
  unread: number
  inbound: number
  outbound: number
  lastAt?: number | null
}

export interface ChannelsResponse {
  enabled: boolean
  channels: ChannelSummary[]
  totals?: { channels: number; configured: number; unread: number; inbound: number; outbound: number }
}