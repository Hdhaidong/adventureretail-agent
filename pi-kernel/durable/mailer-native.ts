// durable/mailer-native.ts — 邮件通道(官方 pi-durable 原语版,SAW v2 迁移)。
// 纯内存模块(SMTP 会话/MOCK 落盘),无 defineDoc;只把 deliver + mailer_send 工具包成 defineExtension。
// createMailerTransport/createDraftDeliverer 复用旧 plugins/mailer.ts(SMTP 客户端无需迁移),本模块即 durable 装配面。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import { createDraftDeliverer, createMailerTransport, type MailMessage, type MailerOptions, type SmtpConfig } from './mailer.ts'

export interface NativeMailerOptions extends MailerOptions {
  outboxDir: string
  logger?: (level: 'info' | 'warn' | 'error', message: string) => void
  onEvent?: (type: 'sent' | 'failed', payload: { to: string; subject: string; mock?: boolean; error?: string }) => void
}

export interface NativeMailerService {
  readonly extension: Extension
  deliver(msg: MailMessage): Promise<{ mock: boolean }>
  readonly mode: 'smtp' | 'mock'
}

export function createNativeMailer(opts: NativeMailerOptions): NativeMailerService {
  const transport = createMailerTransport({
    smtp: opts.smtp,
    consentGranted: opts.consentGranted,
    subjectPrefix: opts.subjectPrefix,
    outboxDir: opts.outboxDir,
    logger: opts.logger,
    onEvent: opts.onEvent,
  })

  const sendTool = defineTool({
    name: 'mailer_send',
    description: '发送纯文本邮件(外发写操作,需审批;未配 SMTP 或未授权 consentGranted 时 MOCK 落盘)',
    parameters: Type.Object({ to: Type.String(), subject: Type.String(), body: Type.String() }),
    async execute(args) {
      const { mock } = await transport.deliver({ to: args.to, subject: args.subject, body: args.body })
      return { output: [{ type: 'text', text: `${args.to}:${mock ? 'MOCK 落盘' : '已发送'}` }] }
    },
  })

  const extension = defineExtension({ name: 'mailer', tools: [sendTool] })

  return { extension, deliver: transport.deliver, mode: transport.mode }
}

export { createMailerTransport, createDraftDeliverer }
export type { MailMessage, MailerOptions, SmtpConfig }
