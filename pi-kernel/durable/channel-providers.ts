// durable/channel-providers.ts — 真实渠道适配器 v2.3.0(零业务):Slack 出站 + Slack/WhatsApp 入站验签与归一。
// 设计:
//   - Slack 出站:Web API chat.postMessage(SLACK_BOT_TOKEN),providerMessageId = 消息 ts;
//   - 入站验签(纯函数,供 webhook-gateway 调):Slack signing secret HMAC-SHA256("v0:{ts}:{body}") +
//     时间窗 ±5 分钟;WhatsApp Cloud API x-hub-signature-256 = HMAC-SHA256(appSecret, body) 十六进制;
//   - 入站归一:Slack event(payload.event.text/channel/user)与 WhatsApp(entry[].changes[].value.messages[0])
//     → InboundMessage 形状(与 im-adapters.ts 同族);
//   - 诚实降级:未配置如实报;签名不符拒绝,不静默;
//   - 传输注入:send(input, fetchImpl) 与 channels-native 同契约,测试用假端点离线跑。
// 注:ChannelKind 联合类型在 channels-native.ts(v2.3.0 接线时扩 'slack');本文件先以字面量实现,接线时统一。

import { createHmac, timingSafeEqual } from 'node:crypto'
import type { ChannelProvider, ChannelSendInput, ChannelSendResult } from './channels-native.ts'

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}

// ---------------------------------------------------------------------------
// Slack 出站
// ---------------------------------------------------------------------------

/** Slack Bot 渠道(需 SLACK_BOT_TOKEN;to = 频道 ID,如 C01ABC) */
export class SlackProvider implements ChannelProvider {
  readonly kind = 'slack' as ChannelProvider['kind']
  constructor(
    private readonly botToken?: string,
    private readonly apiBase: string = 'https://slack.com/api',
  ) {}
  get configured(): boolean {
    return Boolean(this.botToken)
  }
  get configHint(): string {
    return this.configured ? '已配置' : '未配置:需 SLACK_BOT_TOKEN(Slack App · chat:write scope)'
  }
  async send(input: ChannelSendInput, fetchImpl: typeof fetch): Promise<ChannelSendResult> {
    if (!this.configured) return { id: input.to, channel: input.channel, status: 'failed', error: this.configHint }
    const resp = await fetchImpl(`${this.apiBase}/chat.postMessage`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.botToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ channel: input.to, text: input.text }),
    })
    const body = (await resp.json()) as { ok?: boolean; ts?: string; error?: string }
    if (!resp.ok || body.ok !== true) {
      return { id: input.to, channel: input.channel, status: 'failed', error: body.error ?? `HTTP ${resp.status}` }
    }
    return { id: input.to, channel: input.channel, status: 'sent', providerMessageId: body.ts }
  }
}

// ---------------------------------------------------------------------------
// 入站验签(纯函数)
// ---------------------------------------------------------------------------

export interface SlackVerifyInput {
  signingSecret: string
  /** 请求头 X-Slack-Signature,形如 v0=hex */
  signature: string
  /** 请求头 X-Slack-Request-Timestamp(秒) */
  timestamp: string
  /** 原始请求体(未解析的字符串,Slack 签名对原文计算) */
  body: string
  /** 当前 Unix 秒(缺省 Date.now()/1000;测试注入) */
  nowSec?: number
  /** 时间窗(秒,缺省 ±300) */
  windowSec?: number
}

/** Slack 入站验签:v0:{ts}:{body} 的 HMAC-SHA256 + 时间窗;不符即拒绝 */
export function verifySlackSignature(input: SlackVerifyInput): boolean {
  const now = input.nowSec ?? Math.floor(Date.now() / 1000)
  const ts = Number(input.timestamp)
  if (!Number.isFinite(ts) || Math.abs(now - ts) > (input.windowSec ?? 300)) return false
  const expected = 'v0=' + createHmac('sha256', input.signingSecret).update(`v0:${input.timestamp}:${input.body}`, 'utf8').digest('hex')
  return safeEqual(expected, input.signature)
}

export interface WhatsAppVerifyInput {
  appSecret: string
  /** 请求头 X-Hub-Signature-256,形如 sha256=hex */
  signature: string
  /** 原始请求体 */
  body: string
}

/** WhatsApp Cloud API 入站验签:HMAC-SHA256(appSecret, body) 十六进制;不符即拒绝 */
export function verifyWhatsAppSignature(input: WhatsAppVerifyInput): boolean {
  const expected = 'sha256=' + createHmac('sha256', input.appSecret).update(input.body, 'utf8').digest('hex')
  return safeEqual(expected, input.signature)
}

// ---------------------------------------------------------------------------
// 入站归一(纯函数,与 im-adapters.ts 的 InboundMessage 同族形状)
// ---------------------------------------------------------------------------

export interface ChannelInboundMessage {
  id: string
  channel: 'slack' | 'whatsapp'
  /** 发送方/会话标识:Slack=channel(id);WhatsApp=wa_id(手机号) */
  peer: string
  /** 发送者(Slack user id / WhatsApp wa_id) */
  from?: string
  text: string
  at: string
}

/** Slack Events API 载荷归一:只取 message 事件(非 message/缺 channel/编辑/机器人则 null,诚实跳过) */
export function normalizeSlackInbound(payload: {
  event?: { type?: string; ts?: string; channel?: string; user?: string; text?: string; subtype?: string; bot_id?: string }
}): ChannelInboundMessage | null {
  const event = payload?.event
  if (!event || event.type !== 'message' || !event.ts || !event.channel || !event.text || event.bot_id) return null
  return {
    id: event.ts,
    channel: 'slack',
    peer: event.channel,
    ...(event.user ? { from: event.user } : {}),
    text: event.text,
    at: new Date(Number(event.ts) * 1000).toISOString(),
  }
}

/** WhatsApp Cloud API webhook 载荷归一:取第一条文本消息;无消息/缺 from 则 null(如 status 回执) */
export function normalizeWhatsAppInbound(payload: {
  entry?: Array<{ changes?: Array<{ value?: { messages?: Array<{ id?: string; from?: string; timestamp?: string; text?: { body?: string } }>; statuses?: Array<Record<string, unknown>> } }> }>
}): ChannelInboundMessage | null {
  const message = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]
  if (!message?.id || !message.from || !message.text?.body) return null
  const at = message.timestamp && /^\d+$/.test(message.timestamp) ? new Date(Number(message.timestamp) * 1000).toISOString() : new Date().toISOString()
  return {
    id: message.id,
    channel: 'whatsapp',
    peer: message.from,
    from: message.from,
    text: message.text.body,
    at,
  }
}
