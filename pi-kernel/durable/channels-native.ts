// durable/channels-native.ts — 真实渠道(对标 OpenClaw channels / OpenWork WhatsApp·Telegram 对齐,唯一双向价值的缺口)。
// 设计:
//   - 三 provider:WhatsApp Business Cloud API + Telegram Bot API + Slack Bot API(fetchImpl 可注入,测试用假端点);
//     Slack 实现与 Slack/WhatsApp 入站验签归一见 channel-providers.ts(v2.3.0);
//   - 治理:channels_send 是写操作,走审批升级协议(首次拒绝+机器可读提示 → 原样重试 → 人工确认)——
//     "对外消息必过闸门"的草稿闸门哲学延伸到真实渠道;
//   - 诚实降级:provider 未配置(缺 env/凭据)时如实报"未配置",不伪装成功(own-data 同款哲学);
//   - 真相源 = defineDoc(ar.channels.state):outbox 落盘 + 重启回读。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'
import type { ApprovalGate } from '../extensions/approval-audit.ts'
import { SlackProvider } from './channel-providers.ts'

export type ChannelKind = 'whatsapp' | 'telegram' | 'slack'

export interface ChannelSendInput {
  channel: ChannelKind
  /** 接收方:WhatsApp 为手机号(含国家码,如 86138...);Telegram 为 chat_id */
  to: string
  text: string
}

export interface ChannelSendResult {
  id: string
  channel: ChannelKind
  status: 'sent' | 'mock' | 'failed'
  providerMessageId?: string
  error?: string
}

export interface ChannelProvider {
  readonly kind: ChannelKind
  readonly configured: boolean
  readonly configHint: string
  send(input: ChannelSendInput, fetchImpl: typeof fetch): Promise<ChannelSendResult>
}

/** WhatsApp Business Cloud API(需 WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID) */
export class WhatsAppProvider implements ChannelProvider {
  readonly kind = 'whatsapp' as const
  constructor(
    private readonly token?: string,
    private readonly phoneNumberId?: string,
    private readonly apiVersion: string = 'v21.0',
  ) {}
  get configured(): boolean {
    return Boolean(this.token && this.phoneNumberId)
  }
  get configHint(): string {
    return this.configured ? '已配置' : '未配置:需 WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID(Meta Business)'
  }
  async send(input: ChannelSendInput, fetchImpl: typeof fetch): Promise<ChannelSendResult> {
    if (!this.configured) return { id: input.to, channel: input.channel, status: 'failed', error: this.configHint }
    const resp = await fetchImpl(`https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: input.to, type: 'text', text: { body: input.text } }),
    })
    const body = (await resp.json()) as { messages?: Array<{ id?: string }>; error?: { message?: string } }
    if (!resp.ok) return { id: input.to, channel: input.channel, status: 'failed', error: body.error?.message ?? `HTTP ${resp.status}` }
    return { id: input.to, channel: input.channel, status: 'sent', providerMessageId: body.messages?.[0]?.id }
  }
}

/** Telegram Bot API(需 TELEGRAM_BOT_TOKEN) */
export class TelegramProvider implements ChannelProvider {
  readonly kind = 'telegram' as const
  constructor(private readonly token?: string) {}
  get configured(): boolean {
    return Boolean(this.token)
  }
  get configHint(): string {
    return this.configured ? '已配置' : '未配置:需 TELEGRAM_BOT_TOKEN(@BotFather)'
  }
  async send(input: ChannelSendInput, fetchImpl: typeof fetch): Promise<ChannelSendResult> {
    if (!this.configured) return { id: input.to, channel: input.channel, status: 'failed', error: this.configHint }
    const resp = await fetchImpl(`https://api.telegram.org/bot${this.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: input.to, text: input.text }),
    })
    const body = (await resp.json()) as { result?: { message_id?: number }; description?: string }
    if (!resp.ok) return { id: input.to, channel: input.channel, status: 'failed', error: body.description ?? `HTTP ${resp.status}` }
    return { id: input.to, channel: input.channel, status: 'sent', providerMessageId: body.result?.message_id ? String(body.result.message_id) : undefined }
  }
}

/** Mock provider(缺省;测试/离线):如实标注 mock */
export class MockChannelProvider implements ChannelProvider {
  constructor(readonly kind: ChannelKind = 'whatsapp' as ChannelKind) {}
  get configured(): boolean {
    return false
  }
  get configHint(): string {
    return '[mock] 未配置真实凭据,消息不会发出'
  }
  async send(input: ChannelSendInput): Promise<ChannelSendResult> {
    return { id: input.to, channel: input.channel, status: 'mock', error: this.configHint }
  }
}

type ChannelsState = {
  seq: number
  outbox: Array<{ id: string; channel: string; to: string; text: string; status: string; providerMessageId?: string; error?: string; at: string }>
}

function initialChannelsState(): ChannelsState {
  return { seq: 0, outbox: [] }
}

export const ChannelsDoc = defineDoc<ChannelsState>({
  kind: 'ar.channels.state',
  version: 1,
  scope: 'session',
  initial: initialChannelsState,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.channels.state: 无法迁移版本 ${fromVersion}`)
    return value as ChannelsState
  },
})

export interface NativeChannelsService {
  readonly extension: Extension
  /** 发送:走审批升级协议;结果落 outbox(defineDoc) */
  send(input: ChannelSendInput, fetchImpl?: typeof fetch): Promise<ChannelSendResult>
  /** outbox 历史 */
  history(limit?: number): Promise<Array<ChannelSendResult & { at: string }>>
  /** 渠道配置状态(诚实) */
  status(): Array<{ channel: ChannelKind; configured: boolean; hint: string }>
}

export function createNativeChannels(
  harness: Harness,
  opts: { providers?: ChannelProvider[]; gate?: ApprovalGate; fetchImpl?: typeof fetch } = {},
): NativeChannelsService {
  const context: Context = BACKGROUND_CONTEXT
  const providers = new Map<ChannelKind, ChannelProvider>()
  for (const p of opts.providers ?? [new WhatsAppProvider(), new TelegramProvider(), new SlackProvider()]) providers.set(p.kind, p)
  const doFetch = opts.fetchImpl ?? fetch

  async function record(result: ChannelSendResult & { text: string }): Promise<void> {
    await harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(ChannelsDoc)
      doc.outbox.push({
        id: `ch-${++doc.seq}`,
        channel: result.channel,
        to: result.id,
        text: result.text,
        status: result.status,
        ...(result.providerMessageId ? { providerMessageId: result.providerMessageId } : {}),
        ...(result.error ? { error: result.error } : {}),
        at: new Date().toISOString(),
      })
    }, context)
  }

  async function send(input: ChannelSendInput, fetchImpl?: typeof fetch): Promise<ChannelSendResult> {
    const provider = providers.get(input.channel)
    if (!provider) throw new Error(`未知渠道:${input.channel}(可用:${[...providers.keys()].join('、')})`)
    if (!input.text.trim()) throw new Error('消息正文不能为空')
    // 审批升级协议:首次拒绝+机器可读提示 → 原样重试 → 人工确认
    let approved = true
    let denialReason = ''
    let denialHint = ''
    if (opts.gate) {
      const decision = await opts.gate.checkWithEscalation({ tool: 'channels_send', input: { ...input } })
      approved = decision.approved
      if (!approved) {
        denialReason = decision.reason ?? '写操作需人工确认(对外发信)'
        denialHint = decision.escalationHint ? ` ${decision.escalationHint}` : ''
      }
    }
    if (!approved) {
      return { id: input.to, channel: input.channel, status: 'failed', error: `审批拒绝:${denialReason}${denialHint}` }
    }

    const result = await provider.send(input, fetchImpl ?? doFetch)
    await record({ ...result, text: input.text })
    return result
  }

  async function history(limit = 50): Promise<Array<ChannelSendResult & { at: string; text: string }>> {
    const snapshot = await harness.snapshot(ChannelsDoc, context)
    return (snapshot?.outbox ?? []).slice(-limit).map((o) => ({
      id: o.to,
      channel: o.channel as ChannelKind,
      status: o.status as ChannelSendResult['status'],
      ...(o.providerMessageId ? { providerMessageId: o.providerMessageId } : {}),
      ...(o.error ? { error: o.error } : {}),
      at: o.at,
      text: o.text,
    }))
  }

  function status(): Array<{ channel: ChannelKind; configured: boolean; hint: string }> {
    return [...providers.values()].map((p) => ({ channel: p.kind, configured: p.configured, hint: p.configHint }))
  }

  const listTool = defineTool({
    name: 'channels_list',
    description: '查看渠道配置状态与最近外发历史(只读)',
    parameters: Type.Object({}),
    async execute() {
      const st = status()
      const h = await history(10)
      const lines = [
        ...st.map((s) => `- ${s.channel}: ${s.hint}`),
        ...h.map((o) => `  · [${o.status}] ${o.channel}→${o.id}: ${o.text.slice(0, 60)}`),
      ]
      return { output: [{ type: 'text', text: lines.join('\n') || '(无)' }] }
    },
  })

  const sendTool = defineTool({
    name: 'channels_send',
    description: '经真实渠道发消息(WhatsApp/Telegram/Slack;写操作,过审批升级协议:首次拒绝→原样重试→人工确认)',
    parameters: Type.Object({
      channel: Type.Union([Type.Literal('whatsapp'), Type.Literal('telegram'), Type.Literal('slack')]),
      to: Type.String({ description: 'WhatsApp=手机号(含国家码);Telegram=chat_id;Slack=频道 ID' }),
      text: Type.String({ description: '消息正文' }),
    }),
    async execute(args) {
      const r = await send(args as ChannelSendInput)
      if (r.status === 'failed') throw new Error(`渠道发送失败:${r.error ?? '未知'}`)
      const text = r.status === 'sent' ? `已发送 ${r.channel}→${r.id}(provider 消息 id:${r.providerMessageId ?? '?'})` : `[${r.status}] ${r.error ?? ''}`
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'channels', tools: [listTool, sendTool] })

  return { extension, send, history, status }
}
