// durable/webhook-gateway.ts — 网络钩子（入站 + 出站）
// 定位：底座能力（零业务）——只负责「订阅 / 签名 / 投递 / 重试 / 死信 / 入站验签」。
//
// 出站：订阅 topics → publish(topic, payload) → HMAC-SHA256 签名 POST → 指数退避重试 → 死信。
// 入站：POST /webhooks/:source，校验 X-Webhook-Signature(HMAC over `${ts}.${rawBody}`) + 时间窗
//       + event-id 幂等；通过后交给宿主 onInbound 映射（消息入网关 / 建任务 / 仅记录）。
//
// 红线：
//   - 订阅/密钥/启用/重发 仅宿主/UI；模型只读 webhook_list / webhook_delivery_list；
//   - secret 永不回显（只返回 secretSet）；
//   - 入站必须验签，未注册 source 一律 401；
//   - 投递 url 仅 http/https；不自动跟随重定向（防 SSRF）。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export interface WebhookSubscription {
  id: string
  url: string
  topics: string[]
  secret: string
  enabled: boolean
  createdAt: string
}

export interface MaskedSubscription {
  id: string
  url: string
  topics: string[]
  enabled: boolean
  secretSet: boolean
  createdAt: string
}

export interface DeliveryRecord {
  id: string
  subscriptionId: string
  topic: string
  url: string
  status: 'pending' | 'ok' | 'failed' | 'dead'
  attempts: number
  statusCode?: number
  error?: string
  payload: string
  createdAt: string
  lastAttemptAt?: string
}

export interface InboundResult {
  ok: boolean
  status: number
  duplicate?: boolean
  source?: string
  eventId?: string
  error?: string
}

export interface WebhookGatewayOptions {
  stateDir: string
  fetchImpl?: typeof fetch
  maxAttempts?: number
  retryBaseMs?: number
  timeoutMs?: number
  logger?: (level: 'warn' | 'info', message: string) => void
  /** 入站通过验签后的宿主映射（消息/任务/其他） */
  onInbound?: (source: string, event: Record<string, unknown>) => void | Promise<void>
  /** 可注入的固定密钥（source → secret），便于宿主配置 */
  inboundSecrets?: Record<string, string>
}

export interface WebhookGateway {
  readonly extension: Extension
  list(): MaskedSubscription[]
  inboundSources(): string[]
  subscribe(input: { url: string; topics: string[]; secret?: string; enabled?: boolean }): MaskedSubscription
  remove(id: string): boolean
  setEnabled(id: string, enabled: boolean): MaskedSubscription | undefined
  publish(topic: string, payload: unknown): void
  flush(): Promise<void>
  deliveries(filter?: { subscriptionId?: string; status?: DeliveryRecord['status']; limit?: number }): DeliveryRecord[]
  registerInbound(source: string, secret: string): void
  ingest(source: string, headers: Record<string, string | string[] | undefined>, rawBody: string): InboundResult
}

const MAX_BODY = 256 * 1024
const WINDOW_SECONDS = 300

function hmac(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data, 'utf8').digest('hex')
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}

export function createWebhookGateway(opts: WebhookGatewayOptions): WebhookGateway {
  const stateDir = opts.stateDir.replaceAll('\\', '/')
  const subsFile = join(stateDir, 'webhooks.jsonl')
  const deliveriesFile = join(stateDir, 'webhook-deliveries.jsonl')
  const inboundFile = join(stateDir, 'webhook-inbound.jsonl')
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 4)
  const retryBaseMs = Math.max(0, opts.retryBaseMs ?? 200)
  const timeoutMs = Math.max(500, opts.timeoutMs ?? 10_000)
  const fetchImpl = opts.fetchImpl ?? fetch
  const logger = opts.logger ?? (() => {})

  const subs = new Map<string, WebhookSubscription>()
  const deliveries = new Map<string, DeliveryRecord>()
  const seenEvents = new Set<string>()
  const inboundSecrets = new Map<string, string>(Object.entries(opts.inboundSecrets ?? {}))
  const pending: Promise<void>[] = []

  function append(file: string, event: Record<string, unknown>): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存态
    }
  }

  function load(): void {
    if (existsSync(subsFile)) {
      for (const line of readFileSync(subsFile, 'utf8').split('\n')) {
        if (!line.trim()) continue
        try {
          const ev = JSON.parse(line) as { kind?: string; sub?: WebhookSubscription; id?: string; source?: string; secret?: string }
          if (ev.kind === 'sub.created' && ev.sub?.id) subs.set(ev.sub.id, ev.sub)
          if (ev.kind === 'sub.removed' && ev.id) subs.delete(ev.id)
          if (ev.kind === 'sub.updated' && ev.sub?.id) subs.set(ev.sub.id, ev.sub)
          if (ev.kind === 'inbound.registered' && ev.source && ev.secret) inboundSecrets.set(ev.source, ev.secret)
        } catch { /* 坏行跳过 */ }
      }
    }
    if (existsSync(deliveriesFile)) {
      for (const line of readFileSync(deliveriesFile, 'utf8').split('\n')) {
        if (!line.trim()) continue
        try {
          const ev = JSON.parse(line) as { kind?: string; record?: DeliveryRecord }
          if (ev.kind === 'delivery.updated' && ev.record?.id) deliveries.set(ev.record.id, ev.record)
        } catch { /* 坏行跳过 */ }
      }
    }
    if (existsSync(inboundFile)) {
      for (const line of readFileSync(inboundFile, 'utf8').split('\n')) {
        if (!line.trim()) continue
        try {
          const ev = JSON.parse(line) as { kind?: string; key?: string }
          if (ev.kind === 'inbound.seen' && ev.key) seenEvents.add(ev.key)
        } catch { /* 坏行跳过 */ }
      }
    }
  }

  function mask(sub: WebhookSubscription): MaskedSubscription {
    return { id: sub.id, url: sub.url, topics: [...sub.topics], enabled: sub.enabled, secretSet: Boolean(sub.secret), createdAt: sub.createdAt }
  }

  function persist(sub: WebhookSubscription, kind: 'sub.created' | 'sub.updated'): void {
    append(subsFile, { kind, at: new Date().toISOString(), sub })
  }

  function saveDelivery(record: DeliveryRecord): void {
    append(deliveriesFile, { kind: 'delivery.updated', at: new Date().toISOString(), record })
  }

  function validUrl(url: string): boolean {
    try {
      const parsed = new URL(url)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch {
      return false
    }
  }

  function signatureHeaders(sub: WebhookSubscription, delivery: DeliveryRecord): Record<string, string> {
    const timestamp = Math.floor(Date.now() / 1000).toString()
    const signature = hmac(sub.secret, `${timestamp}.${delivery.payload}`)
    return {
      'content-type': 'application/json',
      'user-agent': 'pi-kernel-webhook/1.0',
      'x-webhook-id': delivery.id,
      'x-webhook-topic': delivery.topic,
      'x-webhook-timestamp': timestamp,
      'x-webhook-signature': `sha256=${signature}`,
    }
  }

  async function attempt(sub: WebhookSubscription, record: DeliveryRecord): Promise<DeliveryRecord> {
    record.attempts += 1
    record.lastAttemptAt = new Date().toISOString()
    record.status = record.attempts >= maxAttempts ? 'failed' : 'pending'
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      const response = await fetchImpl(sub.url, {
        method: 'POST',
        headers: signatureHeaders(sub, record),
        body: record.payload,
        redirect: 'manual',
        signal: controller.signal,
      })
      clearTimeout(timer)
      record.statusCode = response.status
      if (response.ok) {
        record.status = 'ok'
      } else {
        record.error = `HTTP ${response.status}`
        record.status = record.attempts >= maxAttempts ? 'dead' : 'failed'
      }
    } catch (error) {
      record.error = error instanceof Error ? error.message : String(error)
      record.status = record.attempts >= maxAttempts ? 'dead' : 'failed'
    }
    saveDelivery(record)
    return record
  }

  async function deliverWithRetry(sub: WebhookSubscription, record: DeliveryRecord): Promise<void> {
    for (let i = 0; i < maxAttempts; i++) {
      const result = await attempt(sub, record)
      if (result.status === 'ok' || result.status === 'dead') return
      if (record.attempts < maxAttempts) {
        const wait = retryBaseMs * 2 ** (record.attempts - 1)
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
      }
    }
  }

  function publish(topic: string, payload: unknown): void {
    let body: string
    try {
      body = JSON.stringify(payload ?? null)
    } catch {
      body = JSON.stringify({ error: 'payload 不可序列化' })
    }
    if (Buffer.byteLength(body, 'utf8') > MAX_BODY) {
      logger('warn', `webhook payload 超过 ${MAX_BODY} 字节，topic=${topic} 已丢弃`)
      return
    }
    for (const sub of subs.values()) {
      if (!sub.enabled || !sub.topics.includes(topic)) continue
      const record: DeliveryRecord = {
        id: `wd-${randomUUID().slice(0, 8)}`,
        subscriptionId: sub.id,
        topic,
        url: sub.url,
        status: 'pending',
        attempts: 0,
        payload: body,
        createdAt: new Date().toISOString(),
      }
      deliveries.set(record.id, record)
      saveDelivery(record)
      const task = deliverWithRetry(sub, record).catch(() => {})
      pending.push(task)
    }
  }

  function list(): MaskedSubscription[] {
    return [...subs.values()].map(mask)
  }

  function inboundSources(): string[] {
    return [...inboundSecrets.keys()]
  }

  function subscribe(input: { url: string; topics: string[]; secret?: string; enabled?: boolean }): MaskedSubscription {
    if (!validUrl(input.url)) throw new Error('webhook url 必须是 http/https')
    const topics = (input.topics ?? []).map(String).filter(Boolean)
    if (topics.length === 0) throw new Error('至少订阅一个 topic')
    const sub: WebhookSubscription = {
      id: `wh-${randomUUID().slice(0, 8)}`,
      url: input.url,
      topics,
      secret: input.secret ?? randomBytes(24).toString('hex'),
      enabled: input.enabled !== false,
      createdAt: new Date().toISOString(),
    }
    subs.set(sub.id, sub)
    persist(sub, 'sub.created')
    return mask(sub)
  }

  function remove(id: string): boolean {
    if (!subs.has(id)) return false
    subs.delete(id)
    append(subsFile, { kind: 'sub.removed', at: new Date().toISOString(), id })
    return true
  }

  function setEnabled(id: string, enabled: boolean): MaskedSubscription | undefined {
    const sub = subs.get(id)
    if (!sub) return undefined
    sub.enabled = enabled
    persist(sub, 'sub.updated')
    return mask(sub)
  }

  function deliveriesView(filter: { subscriptionId?: string; status?: DeliveryRecord['status']; limit?: number } = {}): DeliveryRecord[] {
    let list = [...deliveries.values()]
    if (filter.subscriptionId) list = list.filter((r) => r.subscriptionId === filter.subscriptionId)
    if (filter.status) list = list.filter((r) => r.status === filter.status)
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return filter.limit ? list.slice(0, filter.limit) : list
  }

  function registerInbound(source: string, secret: string): void {
    if (!source || !secret) throw new Error('source/secret 不能为空')
    inboundSecrets.set(source, secret)
    append(subsFile, { kind: 'inbound.registered', at: new Date().toISOString(), source, secret })
  }

  function header(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
    const value = headers[name] ?? headers[name.toLowerCase()]
    return Array.isArray(value) ? value[0] : value
  }

  function ingest(source: string, headers: Record<string, string | string[] | undefined>, rawBody: string): InboundResult {
    const secret = inboundSecrets.get(source)
    if (!secret) return { ok: false, status: 401, error: `未注册的 webhook source:${source}` }
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY) return { ok: false, status: 413, error: 'body 过大' }
    const timestamp = header(headers, 'x-webhook-timestamp')
    const signature = header(headers, 'x-webhook-signature')
    if (!timestamp || !signature) return { ok: false, status: 401, error: '缺少签名头' }
    const ts = Number(timestamp)
    if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > WINDOW_SECONDS) {
      return { ok: false, status: 401, error: '时间戳超出窗口' }
    }
    const expected = `sha256=${hmac(secret, `${timestamp}.${rawBody}`)}`
    if (!safeEqual(expected, signature)) return { ok: false, status: 401, error: '签名不匹配' }
    let event: Record<string, unknown>
    try {
      event = JSON.parse(rawBody) as Record<string, unknown>
    } catch {
      return { ok: false, status: 400, error: 'body 不是合法 JSON' }
    }
    const eventId = String(header(headers, 'x-webhook-id') ?? event.id ?? event.eventId ?? '')
    const key = `${source}:${eventId}`
    if (eventId && seenEvents.has(key)) return { ok: true, status: 202, duplicate: true, source, eventId }
    if (eventId) {
      seenEvents.add(key)
      append(inboundFile, { kind: 'inbound.seen', at: new Date().toISOString(), key })
    }
    try {
      void opts.onInbound?.(source, event)
    } catch (error) {
      logger('warn', `onInbound 失败：${String(error)}`)
    }
    return { ok: true, status: 202, source, ...(eventId ? { eventId } : {}) }
  }

  load()

  const listTool = defineTool({
    name: 'webhook_list',
    description: '查看 webhook 订阅（url/topics/启用；不返回密钥）。只读。',
    parameters: Type.Object({}),
    async execute() {
      const list = [...subs.values()].map((s) => `- ${s.id} ${s.enabled ? '启用' : '停用'} ${s.url} [${s.topics.join(',')}]`)
      return { output: [{ type: 'text', text: list.length ? list.join('\n') : '暂无 webhook 订阅' }] }
    },
  })

  const deliveriesTool = defineTool({
    name: 'webhook_delivery_list',
    description: '查看 webhook 投递记录（状态/尝试次数/错误）。只读。',
    parameters: Type.Object({ limit: Type.Optional(Type.Number({ description: '条数，默认 20' })) }),
    async execute(args) {
      const list = deliveriesView({ limit: args.limit ?? 20 })
      const text = list.length
        ? list.map((r) => `- ${r.createdAt} ${r.topic} → ${r.url} ${r.status} (${r.attempts} 次)${r.error ? ` ${r.error}` : ''}`).join('\n')
        : '暂无投递记录'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'webhook-gateway', tools: [listTool, deliveriesTool] })

  return {
    extension,
    list,
    inboundSources,
    subscribe,
    remove,
    setEnabled,
    publish,
    flush: async () => {
      while (pending.length) {
        const batch = pending.splice(0, pending.length)
        await Promise.allSettled(batch)
      }
    },
    deliveries: deliveriesView,
    registerInbound,
    ingest,
  }
}
