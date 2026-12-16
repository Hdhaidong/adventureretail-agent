// durable/channel-inbound.ts — 入站消息编排(零业务,v2.5.0):验签归一后的渠道消息 → 网关收件箱 → (opt-in)任务编排。
// 半自动红线:入收件箱自动(账本行为);建任务 opt-in(autoTask)——任务=草稿,执行仍走既有审批;外发必经 draft-gate/人工。
// 幂等:msg.id 进程内去重(重放不重复入账/建任务);持久账由网关 messages.jsonl 承担(重启不丢)。
// 诚实语义:重复消息返回 duplicate:true 且不带 inbox/task(不伪装二次入账)。

import { normalizeSlackInbound, normalizeWhatsAppInbound, verifySlackSignature, verifyWhatsAppSignature, type ChannelInboundMessage } from './channel-providers.ts'
import type { createMessageGateway } from './message-gateway.ts'
import type { TaskQueueService } from './task-queue.ts'

type Gateway = ReturnType<typeof createMessageGateway>
type InboxMessage = Awaited<ReturnType<Gateway['simulateInbound']>>

export interface InboundRouteResult {
  /** 网关收件箱回执(重复消息不带) */
  inbox?: InboxMessage
  duplicate: boolean
  /** autoTask 编排出的任务(autoTask 关/重复消息不带) */
  task?: { id: string; title: string; instructions: string }
}

export interface ChannelInboundRouter {
  handle(msg: ChannelInboundMessage): Promise<InboundRouteResult>
  /** 已去重消息数(观测用) */
  seenCount(): number
}

export function createChannelInboundRouter(opts: {
  gateway: Gateway
  /** 任务队列:提供且 autoTask=true 才建任务(标题=正文截断,instructions 带 [channel:id] 来源标记) */
  taskQueue?: Pick<TaskQueueService, 'create'>
  autoTask?: boolean
  /** 任务标题截断字符(缺省 40) */
  titleChars?: number
}): ChannelInboundRouter {
  const seen = new Set<string>()
  const titleChars = opts.titleChars ?? 40
  return {
    async handle(msg: ChannelInboundMessage): Promise<InboundRouteResult> {
      if (seen.has(msg.id)) return { duplicate: true }
      seen.add(msg.id)
      const inbox = opts.gateway.simulateInbound(msg.channel, msg.text, msg.peer)
      if (opts.autoTask && opts.taskQueue) {
        const title = msg.text.slice(0, titleChars)
        const instructions = `[channel:${msg.channel}] ${msg.text}`
        const created = opts.taskQueue.create({ title, instructions })
        return { inbox, duplicate: false, task: { id: created.id, title, instructions } }
      }
      return { inbox, duplicate: false }
    },
    seenCount: () => seen.size,
  }
}

// ---------------------------------------------------------------------------
// 真实 webhook 端点处理器(v2.5.2):HTTP 语义在此定,验签/归一纯函数在 channel-providers。
// 返回 { status, body } 由投影层直接写回;密钥未配置 = 501 诚实;验签不过 = 401 拒绝。
// ---------------------------------------------------------------------------

export interface WebhookReply {
  status: number
  body: Record<string, unknown>
}

export interface ChannelWebhookHandler {
  /** Slack Events API:URL 验证握手(challenge 原样回)→ 验签 → 归一 → 编排 */
  slack(headers: Record<string, string | string[] | undefined>, rawBody: string): Promise<WebhookReply>
  /** Meta GET 握手:hub.mode=subscribe 且 hub.verify_token 匹配 → 回显 hub.challenge */
  whatsappVerify(query: Record<string, string>): WebhookReply
  /** WhatsApp Cloud API POST:x-hub-signature-256 验签 → 归一 → 编排 */
  whatsapp(headers: Record<string, string | string[] | undefined>, rawBody: string): Promise<WebhookReply>
}

export function createChannelWebhookHandler(opts: {
  router: ChannelInboundRouter
  /** 归一/验签纯函数注入(默认 channel-providers 实现;测试可替换) */
  verifySlack?: typeof verifySlackSignature
  verifyWhatsApp?: typeof verifyWhatsAppSignature
  normalizeSlack?: typeof normalizeSlackInbound
  normalizeWhatsApp?: typeof normalizeWhatsAppInbound
  slackSigningSecret?: string
  whatsappAppSecret?: string
  whatsappVerifyToken?: string
}): ChannelWebhookHandler {
  const vSlack = opts.verifySlack ?? verifySlackSignature
  const vWa = opts.verifyWhatsApp ?? verifyWhatsAppSignature
  const nSlack = opts.normalizeSlack ?? normalizeSlackInbound
  const nWa = opts.normalizeWhatsApp ?? normalizeWhatsAppInbound
  const h = (headers: Record<string, string | string[] | undefined>, name: string): string => {
    const v = headers[name] ?? headers[name.toLowerCase()]
    return Array.isArray(v) ? (v[0] ?? '') : (v ?? '')
  }
  return {
    async slack(headers, rawBody) {
      if (!opts.slackSigningSecret) return { status: 501, body: { error: 'Slack 入站未配置(SLACK_SIGNING_SECRET)' } }
      let payload: { type?: string; challenge?: string } & Record<string, unknown>
      try {
        payload = JSON.parse(rawBody) as typeof payload
      } catch {
        return { status: 400, body: { error: '非法 JSON' } }
      }
      if (payload.type === 'url_verification') return { status: 200, body: { challenge: payload.challenge ?? '' } }
      const okSig = vSlack
        ? vSlack({ signingSecret: opts.slackSigningSecret, signature: h(headers, 'X-Slack-Signature'), timestamp: h(headers, 'X-Slack-Request-Timestamp'), body: rawBody })
        : false
      if (!okSig) return { status: 401, body: { error: 'Slack 签名验签失败' } }
      const msg = nSlack ? nSlack(payload as never) : null
      if (!msg) return { status: 200, body: { skipped: true } }
      const routed = await opts.router.handle(msg)
      return { status: 200, body: { ok: true, duplicate: routed.duplicate, ...(routed.task ? { task: routed.task } : {}) } }
    },
    whatsappVerify(query) {
      if (!opts.whatsappVerifyToken) return { status: 501, body: { error: 'WhatsApp 入站未配置(WHATSAPP_VERIFY_TOKEN)' } }
      if (query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === opts.whatsappVerifyToken) {
        return { status: 200, body: { challenge: query['hub.challenge'] ?? '' } }
      }
      return { status: 403, body: { error: 'verify token 不匹配' } }
    },
    async whatsapp(headers, rawBody) {
      if (!opts.whatsappAppSecret) return { status: 501, body: { error: 'WhatsApp 入站未配置(WHATSAPP_APP_SECRET)' } }
      const okSig = vWa
        ? vWa({ appSecret: opts.whatsappAppSecret, signature: h(headers, 'X-Hub-Signature-256'), body: rawBody })
        : false
      if (!okSig) return { status: 401, body: { error: 'WhatsApp 签名验签失败' } }
      let payload: Record<string, unknown>
      try {
        payload = JSON.parse(rawBody) as Record<string, unknown>
      } catch {
        return { status: 400, body: { error: '非法 JSON' } }
      }
      const msg = nWa ? nWa(payload as never) : null
      if (!msg) return { status: 200, body: { skipped: true } }
      const routed = await opts.router.handle(msg)
      return { status: 200, body: { ok: true, duplicate: routed.duplicate, ...(routed.task ? { task: routed.task } : {}) } }
    },
  }
}
