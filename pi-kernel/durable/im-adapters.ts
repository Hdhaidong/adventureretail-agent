// durable/im-adapters.ts — IM 平台适配器（飞书 / 企业微信）
// 纯函数：验签 + 入站归一 + 出站格式化；不联网，由 webhook/网关调用。

import { createHash, timingSafeEqual } from 'node:crypto'

export interface InboundMessage {
  id: string
  channel: 'feishu' | 'wecom'
  peer?: string
  text: string
  at: string
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  return ba.length === bb.length && timingSafeEqual(ba, bb)
}

// ---------------- 飞书 ----------------

/** 飞书事件签名：sha256(timestamp + nonce + secret + body)（十六进制） */
export function feishuSignature(timestamp: string, nonce: string, secret: string, body: string): string {
  return createHash('sha256').update(`${timestamp}${nonce}${secret}${body}`, 'utf8').digest('hex')
}

export function verifyFeishu(input: {
  timestamp: string
  nonce: string
  secret: string
  body: string
  signature: string
}): boolean {
  const expected = feishuSignature(input.timestamp, input.nonce, input.secret, input.body)
  return safeEqual(expected, input.signature)
}

/** 飞书 event v2：message.content 是 JSON 字符串（text 消息为 {"text":"..."}） */
export function normalizeFeishu(body: { event?: { message?: { message_id?: string; create_time?: string; chat_id?: string; content?: string } } }): InboundMessage | null {
  const message = body?.event?.message
  if (!message?.message_id) return null
  let text = ''
  try {
    const parsed = JSON.parse(message.content ?? '{}') as { text?: string }
    text = parsed.text ?? message.content ?? ''
  } catch {
    text = message.content ?? ''
  }
  const at = message.create_time && /^\d+$/.test(message.create_time)
    ? new Date(Number(message.create_time)).toISOString()
    : new Date().toISOString()
  return {
    id: message.message_id,
    channel: 'feishu',
    ...(message.chat_id ? { peer: message.chat_id } : {}),
    text,
    at,
  }
}

export function formatFeishu(text: string): { msg_type: 'text'; content: { text: string } } {
  return { msg_type: 'text', content: { text } }
}

// ---------------- 企业微信 ----------------

/** 企微回调签名：sha1(排序后的 token/timestamp/nonce 拼接) */
export function wecomSignature(token: string, timestamp: string, nonce: string): string {
  return createHash('sha1').update([token, timestamp, nonce].sort().join(''), 'utf8').digest('hex')
}

export function verifyWecom(input: { token: string; timestamp: string; nonce: string; signature: string }): boolean {
  return safeEqual(wecomSignature(input.token, input.timestamp, input.nonce), input.signature)
}

function xmlTag(xml: string, tag: string): string | undefined {
  const match = new RegExp(`<${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tag}>|<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)
  return match ? (match[1] ?? match[2]) : undefined
}

export function normalizeWecom(xml: string): InboundMessage | null {
  const msgId = xmlTag(xml, 'MsgId') ?? xmlTag(xml, 'MsgID')
  const from = xmlTag(xml, 'FromUserName')
  const content = xmlTag(xml, 'Content') ?? ''
  if (!msgId) return null
  return {
    id: msgId,
    channel: 'wecom',
    ...(from ? { peer: from } : {}),
    text: content.trim(),
    at: new Date().toISOString(),
  }
}

export function formatWecom(text: string): string {
  return `<xml><Content><![CDATA[${text}]]></Content></xml>`
}
