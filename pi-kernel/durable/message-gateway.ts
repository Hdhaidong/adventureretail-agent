// durable/message-gateway.ts — 消息网关(频道模块数据源,mc 系列)。
// 设计决策(源自 OpenWorker REA 实证 + 星轨 IM_CHANNELS 目录形态):
//   - 渠道目录: 缺省三平台 whatsapp/wecom/slack 占位(status:'mock',对齐星轨渠道目录
//     brandName/icon 字段);宿主注入 channels 覆盖,真实凭据/连接由宿主插件经 binding
//     注入 —— 底座零业务红线,底座只做渠道抽象 + mock adapter。
//   - 收件箱: 统一 messages.jsonl append-only(message.received/message.sent 事件),
//     重启回读重建;半行(并发写入)跳过不阻断启动(对齐 task-queue/draft-gate 容错)。
//     seq 全局单调递增(回读自最大 seq 恢复,重启不冲突)。
//   - unread 水位线(吸收 OpenWorker chat_cursors cursor_key→read_seq 模式):
//     channel→lastReadSeq 落 channel-read.json;unread = 该渠道 seq>水位线的入站
//     消息数 —— 天然幂等,重启不漂移,规避计数器累加错位。
//   - 外发红线: send/simulateInbound 仅 service API(宿主/UI 调用);AI 外发必须走
//     draft-gate 审批后由宿主调 send。模型工具只读(channel_list/channel_history)。
//   - 规避 OpenWorker unrouted 无治理坑: send/simulateInbound 未知渠道直接抛错,
//     不静默落死信队列。
//   - 配置继承(v5 吸收点 15,源自 AutoManus General → Per Channel → "Follow general
//     again"): agentConfig 全局默认(宿主注入,值不透明) + setChannelConfig 渠道覆盖 +
//     followGeneral 一键回归;getChannelConfig 合并视图 = 全局←覆盖浅合并。落
//     channel-config.json;config.* 事件仅经 onEvent(配置是宿主/UI 行为,不进
//     messages.jsonl 消息流);未知渠道拒绝(对齐外发红线)。
//   - onEvent: message.received/message.sent/channel.read → 回调(异常不阻断主流程,
//     只记账)→ 宿主可接 dataBus.publish('channels.inbox', evt) 广播 SSE。

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

/** 渠道目录项(对齐星轨 IM_CHANNELS:brandName/icon 展示字段 + 配置状态) */
export interface ChannelDescriptor {
  /** 渠道标识(如 whatsapp/wecom/slack;插件可自定义) */
  id: string
  /** 展示名(如 WhatsApp / 企业微信 / Slack) */
  brandName: string
  /** 图标标识(展示用;底座不解释) */
  icon?: string
  /** mock = 占位未接真实渠道;configured = 宿主已注入 binding */
  status: 'mock' | 'configured'
  /** 宿主注入的渠道绑定信息(凭据/会话等;底座不解释不落盘) */
  binding?: Record<string, string>
}

/** 入站附件元数据(原始字节落盘,jsonl 只存路径/大小/类型) */
export interface InboxAttachment {
  name: string
  /** 本地绝对路径(正斜杠) */
  path: string
  mime?: string
  size: number
}

/** 宿主/UI 传入的附件(已解码为 Buffer) */
export interface InboxAttachmentInput {
  name: string
  data: Buffer
  mime?: string
}
export interface InboxMessage {
  id: string
  /** 所属渠道(ChannelDescriptor.id) */
  channel: string
  direction: 'in' | 'out'
  /** 对端标识(渠道内会话对端;mock 阶段默认 'local') */
  peer: string
  text: string
  /** 毫秒时间戳 */
  at: number
  /** 全局单调递增序号(水位线判定依据) */
  seq: number
  /** 入站附件(落盘路径元数据;为空/缺省 = 纯文本) */
  attachments?: InboxAttachment[]
}

export type MessageGatewayEvent =
  | { time: number; kind: 'message.received'; message: InboxMessage }
  | { time: number; kind: 'message.sent'; message: InboxMessage }
  | { time: number; kind: 'channel.read'; channel: string; lastReadSeq: number }
  | { time: number; kind: 'config.global.updated'; config: Record<string, string> }
  | { time: number; kind: 'config.channel.updated'; channel: string; override: Record<string, string> }
  | { time: number; kind: 'config.channel.reverted'; channel: string }

export interface MessageGatewayOptions {
  stateDir: string
  /** 附件落盘根目录;缺省 <stateDir>/inbox */
  inboxDir?: string
  /** 渠道目录覆盖(宿主注入真实渠道);缺省三平台 mock 占位 */
  channels?: ChannelDescriptor[]
  /** 全局默认配置(v5 吸收点 15:General 层;键值业务语义由插件定义,底座不解释) */
  agentConfig?: Record<string, string>
  /** 事件回调(异常不阻断主流程,只记账) */
  onEvent?: (event: MessageGatewayEvent) => void
}

export interface MessageGateway {
  /** 渠道目录(注入优先,缺省三平台 mock) */
  channels(): ChannelDescriptor[]
  /** 渠道最近消息(时间正序,旧→新);limit 默认 50 */
  history(channel: string, limit?: number): InboxMessage[]
  /** 外发(direction='out')—— 仅宿主/UI 调用;未知渠道抛错;AI 外发走 draft-gate */
  send(channel: string, text: string, peer?: string): InboxMessage
  /** 模拟入站(direction='in';mock 阶段测试/演示用)—— 仅宿主/UI 调用;
   *  附件原始字节落盘到 <stateDir>/inbox/<channel>/<date>/,jsonl 只存元数据 */
  simulateInbound(channel: string, text: string, peer?: string, files?: InboxAttachmentInput[]): InboxMessage
  /** 未读数 = 该渠道 seq > 水位线的入站消息数 */
  unread(channel: string): number
  /** 推进水位线到该渠道当前最大 seq —— 仅宿主/UI 调用(已读是 UI 行为) */
  markRead(channel: string): void
  /** 全局默认配置(General 层;浅拷贝返回) */
  getGlobalConfig(): Record<string, string>
  /** 修改全局默认(merge patch) —— 仅宿主/UI 调用(配置是宿主管辖,不作模型工具) */
  setGlobalConfig(patch: Record<string, string>): void
  /** 渠道覆盖(Per Channel 层;merge patch) —— 仅宿主/UI 调用;未知渠道抛错 */
  setChannelConfig(channel: string, patch: Record<string, string>): void
  /** 合并视图 = 全局默认 ← 渠道覆盖(浅合并;未覆盖键继承全局) */
  getChannelConfig(channel: string): Record<string, string>
  /** 一键回归全局("Follow general again"):删除该渠道覆盖 —— 仅宿主/UI 调用 */
  followGeneral(channel: string): void
  /** 模型工具(channel_list/channel_history;只读红线) */
  readonly extension: Extension
}

// ---------------------------------------------------------------------------
// 缺省渠道目录(三平台 mock 占位;宿主可注入覆盖)
// ---------------------------------------------------------------------------

export const DEFAULT_CHANNELS: ChannelDescriptor[] = [
  { id: 'whatsapp', brandName: 'WhatsApp', icon: 'whatsapp', status: 'mock' },
  { id: 'wecom', brandName: '企业微信', icon: 'wecom', status: 'mock' },
  { id: 'slack', brandName: 'Slack', icon: 'slack', status: 'mock' },
]

// ---------------------------------------------------------------------------
// 主闭包
// ---------------------------------------------------------------------------

export function createMessageGateway(opts: MessageGatewayOptions): MessageGateway {
  const messagesFile = join(opts.stateDir, 'messages.jsonl').replaceAll('\\', '/')
  const inboxDir = (opts.inboxDir ?? join(opts.stateDir, 'inbox')).replaceAll('\\', '/')
  const readStateFile = join(opts.stateDir, 'channel-read.json').replaceAll('\\', '/')
  const configFile = join(opts.stateDir, 'channel-config.json').replaceAll('\\', '/')
  const catalog = opts.channels ?? DEFAULT_CHANNELS
  const catalogIds = new Set(catalog.map((c) => c.id))

  /** channel → 消息数组(时间正序) */
  const boxes = new Map<string, InboxMessage[]>()
  /** channel → 已读水位线(OpenWorker cursor 模式) */
  const readSeq = new Map<string, number>()
  /** 配置继承状态(v5 吸收点 15):全局默认(General 层) */
  let globalConfig: Record<string, string> = { ...(opts.agentConfig ?? {}) }
  /** channel → 渠道覆盖(Per Channel 层) */
  const channelOverrides = new Map<string, Record<string, string>>()
  let seq = 0

  function append(event: MessageGatewayEvent): void {
    try {
      mkdirSync(dirname(messagesFile), { recursive: true })
      appendFileSync(messagesFile, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存状态(对齐 task-queue/draft-gate 容错)
    }
  }

  /** 仅回调不落盘(channel.read 是 UI 行为,不进消息事件流) */
  function notify(event: MessageGatewayEvent): void {
    try {
      opts.onEvent?.(event)
    } catch {
      // 回调失败静默不阻断主流程(与 append 同级容错)
    }
  }

  /** 落盘 + 回调(message.received/message.sent) */
  function emit(event: MessageGatewayEvent): void {
    append(event)
    notify(event)
  }

  function requireChannel(channel: string): void {
    if (!catalogIds.has(channel)) throw new Error(`未知渠道:${channel}(不在目录内,拒绝静默死信)`)
  }

  function boxOf(channel: string): InboxMessage[] {
    let box = boxes.get(channel)
    if (!box) {
      box = []
      boxes.set(channel, box)
    }
    return box
  }

  function persistReadState(): void {
    try {
      mkdirSync(dirname(readStateFile), { recursive: true })
      writeFileSync(readStateFile, JSON.stringify(Object.fromEntries(readSeq), null, 2), 'utf8')
    } catch {
      // 落盘失败不阻断内存状态
    }
  }

  // 重启回读:messages.jsonl 重建收件箱与全局 seq;半行/坏行跳过
  if (existsSync(messagesFile)) {
    try {
      const lines = readFileSync(messagesFile, 'utf8').split('\n')
      for (const line of lines) {
        if (line.trim().length === 0) continue
        try {
          const event = JSON.parse(line) as MessageGatewayEvent
          if (event.kind !== 'message.received' && event.kind !== 'message.sent') continue
          const m = event.message
          if (!m?.id || typeof m.seq !== 'number') continue
          boxOf(m.channel).push(m)
          if (m.seq > seq) seq = m.seq
        } catch {
          // 半行(并发写入)跳过
        }
      }
    } catch {
      // 整文件读失败按空状态启动(不阻断)
    }
  }
  // 水位线回读
  if (existsSync(readStateFile)) {
    try {
      const parsed = JSON.parse(readFileSync(readStateFile, 'utf8')) as Record<string, unknown>
      for (const [channel, value] of Object.entries(parsed)) {
        if (typeof value === 'number' && Number.isFinite(value)) readSeq.set(channel, value)
      }
    } catch {
      // 坏文件按无水位线启动
    }
  }

  function persistConfig(): void {
    try {
      mkdirSync(dirname(configFile), { recursive: true })
      writeFileSync(
        configFile,
        JSON.stringify({ global: globalConfig, channels: Object.fromEntries(channelOverrides) }, null, 2),
        'utf8',
      )
    } catch {
      // 落盘失败不阻断内存状态
    }
  }

  // 配置继承回读:channel-config.json 重建全局默认与渠道覆盖;持久化优先于种子默认
  // (状态已演进);坏文件按种子默认启动(不阻断)
  if (existsSync(configFile)) {
    try {
      const parsed = JSON.parse(readFileSync(configFile, 'utf8')) as {
        global?: Record<string, unknown>
        channels?: Record<string, Record<string, unknown>>
      }
      if (parsed.global) {
        for (const [k, v] of Object.entries(parsed.global)) if (typeof v === 'string') globalConfig[k] = v
      }
      if (parsed.channels) {
        for (const [channel, override] of Object.entries(parsed.channels)) {
          if (!override || typeof override !== 'object') continue
          const clean: Record<string, string> = {}
          for (const [k, v] of Object.entries(override)) if (typeof v === 'string') clean[k] = v
          if (Object.keys(clean).length > 0) channelOverrides.set(channel, clean)
        }
      }
    } catch {
      // 坏文件按种子默认启动(不阻断)
    }
  }

  function record(channel: string, direction: 'in' | 'out', text: string, peer?: string, attachments?: InboxAttachment[]): InboxMessage {
    requireChannel(channel)
    seq++
    const message: InboxMessage = {
      id: `m-${seq}`,
      channel,
      direction,
      peer: peer ?? 'local',
      text,
      at: Date.now(),
      seq,
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
    }
    boxOf(channel).push(message)
    emit({ time: message.at, kind: direction === 'in' ? 'message.received' : 'message.sent', message })
    return message
  }

  function channels(): ChannelDescriptor[] {
    return catalog.map((c) => ({ ...c, ...(c.binding ? { binding: { ...c.binding } } : {}) }))
  }

  function history(channel: string, limit = 50): InboxMessage[] {
    requireChannel(channel)
    const box = boxes.get(channel) ?? []
    return box.slice(-limit)
  }

  function send(channel: string, text: string, peer?: string): InboxMessage {
    return record(channel, 'out', text, peer)
  }

  function saveAttachment(channel: string, messageId: string, file: InboxAttachmentInput): InboxAttachment {
    const date = new Date().toISOString().slice(0, 10)
    const dir = join(inboxDir, channel, date)
    mkdirSync(dir, { recursive: true })
    const safe = String(file.name || 'file').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80) || 'file'
    const path = join(dir, `${messageId}-${safe}`).replaceAll('\\', '/')
    writeFileSync(path, file.data)
    return { name: file.name, path, ...(file.mime ? { mime: file.mime } : {}), size: file.data.length }
  }

  function simulateInbound(channel: string, text: string, peer?: string, files: InboxAttachmentInput[] = []): InboxMessage {
    requireChannel(channel)
    const messageId = `m-${seq + 1}`
    const attachments = files.map((file) => saveAttachment(channel, messageId, file))
    return record(channel, 'in', text, peer, attachments)
  }

  function unread(channel: string): number {
    const watermark = readSeq.get(channel) ?? 0
    const box = boxes.get(channel) ?? []
    return box.filter((m) => m.direction === 'in' && m.seq > watermark).length
  }

  function markRead(channel: string): void {
    requireChannel(channel)
    const box = boxes.get(channel) ?? []
    const lastSeq = box.length > 0 ? (box[box.length - 1] as InboxMessage).seq : 0
    readSeq.set(channel, lastSeq)
    persistReadState()
    // channel.read 是 UI 已读行为:水位线已落 channel-read.json,事件仅经 onEvent 广播,
    // 不进 messages.jsonl(消息流只存双向消息,规避无关事件混入回读)。
    notify({ time: Date.now(), kind: 'channel.read', channel, lastReadSeq: lastSeq })
  }

  // -------------------------------------------------------------------------
  // 配置继承(v5 吸收点 15):全局默认 → 渠道覆盖 → 一键回归。
  // 配置事件仅经 onEvent 广播(不进 messages.jsonl);配置修改仅宿主/UI(不作模型工具)。
  // -------------------------------------------------------------------------

  function getGlobalConfig(): Record<string, string> {
    return { ...globalConfig }
  }

  function setGlobalConfig(patch: Record<string, string>): void {
    globalConfig = { ...globalConfig, ...patch }
    persistConfig()
    notify({ time: Date.now(), kind: 'config.global.updated', config: { ...globalConfig } })
  }

  function setChannelConfig(channel: string, patch: Record<string, string>): void {
    requireChannel(channel)
    const merged = { ...(channelOverrides.get(channel) ?? {}), ...patch }
    channelOverrides.set(channel, merged)
    persistConfig()
    notify({ time: Date.now(), kind: 'config.channel.updated', channel, override: { ...merged } })
  }

  function getChannelConfig(channel: string): Record<string, string> {
    requireChannel(channel)
    return { ...globalConfig, ...(channelOverrides.get(channel) ?? {}) }
  }

  function followGeneral(channel: string): void {
    requireChannel(channel)
    channelOverrides.delete(channel)
    persistConfig()
    notify({ time: Date.now(), kind: 'config.channel.reverted', channel })
  }

  // -------------------------------------------------------------------------
  // 模型工具(只读红线:send/simulateInbound/markRead 不在此 —— 宿主/UI 专用)
  // -------------------------------------------------------------------------

  const channelListTool = defineTool({
    name: 'channel_list',
    description: '列出消息渠道目录(含各渠道未读数与配置状态;只读)',
    parameters: Type.Object({}),
    async execute() {
      const lines = catalog.map((c) => {
        const parts = [`id=${c.id}`, `name=${c.brandName}`, `status=${c.status}`, `unread=${unread(c.id)}`]
        return parts.join(' ')
      })
      return { output: [{ type: 'text', text: lines.length > 0 ? lines.join('\n') : '(无渠道)' }] }
    },
  })

  const channelHistoryTool = defineTool({
    name: 'channel_history',
    description: '读取渠道最近消息(时间正序,旧→新;只读,不外发不标已读)',
    parameters: Type.Object({
      channel: Type.String({ description: '渠道 id(见 channel_list)' }),
      limit: Type.Optional(Type.Number({ description: '条数,默认 50', minimum: 1, maximum: 200 })),
    }),
    async execute(args) {
      if (!catalogIds.has(args.channel)) {
        return { output: [{ type: 'text', text: `未知渠道:${args.channel}` }] }
      }
      const items = history(args.channel, args.limit ?? 50)
      if (items.length === 0) return { output: [{ type: 'text', text: '(该渠道暂无消息)' }] }
      const text = items
        .map((m) => `[${new Date(m.at).toISOString()}] ${m.direction === 'in' ? m.peer : 'me'}: ${m.text}`)
        .join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({
    name: 'message-gateway',
    tools: [channelListTool, channelHistoryTool],
  })

  return {
    channels,
    history,
    send,
    simulateInbound,
    unread,
    markRead,
    getGlobalConfig,
    setGlobalConfig,
    setChannelConfig,
    getChannelConfig,
    followGeneral,
    extension,
  }
}
