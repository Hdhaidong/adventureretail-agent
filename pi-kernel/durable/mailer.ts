// durable/mailer.ts — 邮件传输(SAW v2 迁移:从 plugins/mailer.ts 迁入 durable,零 kernel/ 依赖)。
//   - SMTP 外发:零依赖内置极简客户端(AUTH LOGIN / STARTTLS / 465 隐式 TLS / 8bit UTF-8)
//   - MOCK 模式:未配置 SMTP 或未授予同意时,邮件落盘 outbox/ 不真发(无凭证亦可联调)
//   - consentGranted 安全闸门:显式 true 才允许真实外发 —— 对应 nanobot 的邮箱访问同意门
//   - createDraftDeliverer:把 deliver 适配成 draft-gate 投递器(P1-⑦ 邮件全链)
// Cordis 壳(createMailerPlugin)留在 plugins/mailer.ts(弃用区,M3 移除);凭证形态沿用
// nanobot 约定:邮箱账号 + 应用密码(如 Gmail App Password),不碰登录密码。

import { mkdirSync, writeFileSync } from 'node:fs'
import { createConnection as netConnect, type Socket } from 'node:net'
import { dirname, join } from 'node:path'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'
import type { DraftDeliverer } from './draft-gate.ts'

export interface SmtpConfig {
  host: string
  /** 默认 587(STARTTLS);465 走隐式 TLS */
  port?: number
  username: string
  /** 应用密码(App Password),非邮箱登录密码 */
  password: string
  /** 默认 true:587 时协商 STARTTLS,465 隐式 TLS;false 仅限本机 relay 测试 */
  useTls?: boolean
  /** 发件人显示名与信封地址,默认 username */
  from?: string
}

export interface MailerOptions {
  smtp?: SmtpConfig
  /** 安全闸门(nanobot consentGranted):显式 true 才真实外发,否则 MOCK */
  consentGranted?: boolean
  /** 任务失败自动告警收件人;不配置则不告警 */
  alertTo?: string | string[]
  /** 主题前缀,如 "[pi-kernel]" */
  subjectPrefix?: string
  /** MOCK 模式的落盘目录,默认 <stateDir>/outbox(由装配层注入) */
  outboxDir?: string
}

export interface MailMessage {
  to: string
  subject: string
  body: string
}

const CRLF = '\r\n'
const REPLY_TIMEOUT_MS = 15_000

/** 非 ASCII 主题按 RFC 2047 B 编码,避免乱码被拒收 */
function encodeSubject(subject: string): string {
  return /^[\x20-\x7e]*$/.test(subject) ? subject : `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`
}

/** 从 "Name <a@b.c>" 提取信封地址 */
function envelopeAddress(addr: string): string {
  const match = addr.match(/<([^>]+)>/)
  return (match ? match[1] : addr).trim()
}

interface SmtpReply {
  code: number
  text: string
}

/** 单次会话型 SMTP 客户端:每次 send 建连、发信、断开,无连接池状态 */
class SmtpSession {
  private socket: Socket | TLSSocket | null = null
  private buffer = ''
  private partial: string[] = []
  private replies: SmtpReply[] = []
  private waiters: Array<() => void> = []
  private failure: Error | null = null

  private attach(socket: Socket | TLSSocket): void {
    this.socket = socket
    socket.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8')
      let nl: number
      while ((nl = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, nl).replace(/\r$/, '')
        this.buffer = this.buffer.slice(nl + 1)
        this.onLine(line)
      }
    })
    socket.once('error', (error) => this.fail(error))
    socket.once('close', () => this.fail(new Error('SMTP 连接中断')))
  }

  private fail(error: Error): void {
    if (!this.failure) this.failure = error
    for (const waiter of this.waiters.splice(0)) waiter()
  }

  /** SMTP 应答可多行(250-… / 250 …),以「数字+空格」行收尾 */
  private onLine(line: string): void {
    this.partial.push(line)
    const match = line.match(/^(\d{3})([ -])/)
    if (match && match[2] === ' ') {
      this.replies.push({ code: Number(match[1]), text: this.partial.join(' ') })
      this.partial = []
      this.waiters.shift()?.()
    }
  }

  private readReply(): Promise<SmtpReply> {
    if (this.replies.length > 0) return Promise.resolve(this.replies.shift()!)
    if (this.failure) return Promise.reject(this.failure)
    return new Promise<SmtpReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.waiters.indexOf(done)
        if (index >= 0) this.waiters.splice(index, 1)
        reject(new Error('SMTP 应答超时'))
      }, REPLY_TIMEOUT_MS)
      const done = () => {
        clearTimeout(timer)
        if (this.failure) reject(this.failure)
        else if (this.replies.length === 0) reject(new Error('SMTP 连接中断'))
        else resolve(this.replies.shift()!)
      }
      this.waiters.push(done)
    })
  }

  private async command(cmd: string, expect: number[]): Promise<SmtpReply> {
    if (!this.socket) throw new Error('SMTP 会话未建立')
    this.socket.write(cmd + CRLF)
    const reply = await this.readReply()
    if (!expect.includes(reply.code)) throw new Error(`SMTP「${cmd.split(' ')[0]}」被拒:${reply.code} ${reply.text}`)
    return reply
  }

  private async startTls(host: string): Promise<void> {
    await this.command('STARTTLS', [220])
    const plain = this.socket as Socket
    // 升级前摘掉明文监听,避免 TLS 握手字节被 utf8 解码损坏
    plain.removeAllListeners('data')
    const secure = await new Promise<TLSSocket>((resolve, reject) => {
      const s = tlsConnect({ socket: plain, servername: host, rejectUnauthorized: true }, () => resolve(s))
      s.once('error', reject)
    })
    this.buffer = ''
    this.partial = []
    this.attach(secure)
  }

  async send(cfg: SmtpConfig, msg: MailMessage): Promise<void> {
    const port = cfg.port ?? 587
    const implicitTls = port === 465 && (cfg.useTls ?? true)
    const socket = implicitTls
      ? await new Promise<TLSSocket>((resolve, reject) => {
          const s = tlsConnect({ host: cfg.host, port, servername: cfg.host, rejectUnauthorized: true }, () => resolve(s))
          s.once('error', reject)
        })
      : await new Promise<Socket>((resolve, reject) => {
          const s = netConnect({ host: cfg.host, port }, () => resolve(s))
          s.once('error', reject)
        })
    this.attach(socket)
    try {
      const greeting = await this.readReply()
      if (greeting.code !== 220) throw new Error(`SMTP 问候异常:${greeting.code} ${greeting.text}`)
      await this.command('EHLO pi-kernel', [250])
      if (!implicitTls && (cfg.useTls ?? true)) {
        await this.startTls(cfg.host)
        await this.command('EHLO pi-kernel', [250])
      }
      await this.command('AUTH LOGIN', [334])
      await this.command(Buffer.from(cfg.username, 'utf8').toString('base64'), [334])
      await this.command(Buffer.from(cfg.password, 'utf8').toString('base64'), [235])
      const from = cfg.from ?? cfg.username
      await this.command(`MAIL FROM:<${envelopeAddress(from)}>`, [250])
      await this.command(`RCPT TO:<${envelopeAddress(msg.to)}>`, [250])
      await this.command('DATA', [354])
      const headers = [
        `From: ${from}`,
        `To: ${msg.to}`,
        `Subject: ${encodeSubject(msg.subject)}`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: 8bit',
        `Date: ${new Date().toUTCString()}`,
      ].join(CRLF)
      // 点填充:正文里以 . 开头的行前补一个点,防止被当作 DATA 结束符
      const body = msg.body
        .replace(/\r?\n/g, CRLF)
        .split(CRLF)
        .map((line) => (line.startsWith('.') ? `.${line}` : line))
        .join(CRLF)
      this.socket!.write(headers + CRLF + CRLF + body + CRLF + '.' + CRLF)
      const dataReply = await this.readReply()
      if (dataReply.code !== 250) throw new Error(`SMTP DATA 被拒:${dataReply.code} ${dataReply.text}`)
      await this.command('QUIT', [221])
    } finally {
      this.socket?.destroy()
      this.socket = null
    }
  }
}

export interface MailerTransportOptions {
  smtp?: SmtpConfig
  consentGranted?: boolean
  subjectPrefix?: string
  outboxDir: string
  logger?: (level: 'info' | 'warn' | 'error', message: string) => void
  onEvent?: (type: 'sent' | 'failed', payload: { to: string; subject: string; mock?: boolean; error?: string }) => void
}

/** 可复用邮件传输：SMTP 或 MOCK 落盘（按 smtp + consentGranted 决定）；供 cli-app draft-gate 与 durable 插件共用 */
export function createMailerTransport(opts: MailerTransportOptions): {
  deliver: (msg: MailMessage) => Promise<{ mock: boolean }>
  mode: 'smtp' | 'mock'
} {
  const prefix = opts.subjectPrefix ? `${opts.subjectPrefix} ` : ''
  const useReal = Boolean(opts.smtp && opts.consentGranted)
  const logger = opts.logger ?? (() => {})
  const onEvent = opts.onEvent ?? (() => {})
  let mockSeq = 0

  async function deliver(msg: MailMessage): Promise<{ mock: boolean }> {
    const subject = prefix + msg.subject
    try {
      if (useReal) {
        await new SmtpSession().send(opts.smtp!, { to: msg.to, subject, body: msg.body })
      } else {
        const file = join(opts.outboxDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${String(++mockSeq).padStart(3, '0')}.json`)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, JSON.stringify({ to: msg.to, subject, body: msg.body, mock: true, at: new Date().toISOString() }, null, 2))
        logger('info', `[MOCK] 邮件落盘(未外发):「${subject}」→ ${msg.to}`)
      }
      onEvent('sent', { to: msg.to, subject, mock: !useReal })
      return { mock: !useReal }
    } catch (error) {
      onEvent('failed', { to: msg.to, subject, error: String(error) })
      throw error
    }
  }

  return { deliver, mode: useReal ? 'smtp' : 'mock' }
}

/**
 * P1-⑦（SMTP 路线）：把 mailer 传输适配成 draft-gate 的投递器（DraftDeliverer）。
 * approved 草稿 → MailMessage → deliver（SMTP 或 MOCK，取决于 consentGranted + smtp）。
 * 只投递 channel=email 的草稿；其它渠道抛错（由调用方决定是否改用别的 deliverer）。
 */
export function createDraftDeliverer(
  deliver: (msg: MailMessage) => Promise<unknown> | unknown,
  opts: { channel?: string } = {},
): DraftDeliverer {
  const channel = opts.channel ?? 'email'
  return async (draft) => {
    if (draft.rendered.channel !== channel) {
      throw new Error(`draft 渠道「${draft.rendered.channel}」非邮件(需 ${channel}):${draft.id}`)
    }
    if (!draft.rendered.to) throw new Error(`draft 缺收件人(to):${draft.id}`)
    await deliver({ to: draft.rendered.to, subject: draft.rendered.subject ?? '', body: draft.rendered.body })
  }
}
