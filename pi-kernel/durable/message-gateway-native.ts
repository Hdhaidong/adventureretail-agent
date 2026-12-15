// durable/message-gateway-native.ts — 消息网关(官方 pi-durable 原语版,SAW v2 迁移 m1-2)。
// 与旧 message-gateway.ts 并行(M2 收口前旧模块保留):治理语义/事件流/工具面与旧版对齐,
// 底座从「自研 JSONL/JSON 回读重建状态」换成官方原语:
//   - 消息/水位线/配置 统一真相源 = defineDoc session 单例(ar.message.gateway.store);
//     旧 messages.jsonl 降级为审计流,旧 channel-read.json/channel-config.json 由 Doc 取代(不再落盘)
//   - 渠道目录仍是宿主注入的内存态(binding 不落盘红线;缺省三平台 mock 占位)
// 治理语义逐条移植:
//   - unread 水位线(channel→lastReadSeq;unread = 该渠道 seq>水位线的入站消息数,
//     幂等不漂移);markRead 推到该渠道当前最大 seq。
//   - 配置继承三层: General(globalConfig) → Per Channel(channelOverrides) → followGeneral 回归;
//     getChannelConfig = 全局←覆盖浅合并。
//   - 未知渠道 requireChannel 直接抛错,不静默落死信(规避 unrouted 无治理坑)。
//   - 事件分类: message.received/message.sent 落 messages.jsonl 审计流 + onEvent;
//     channel.read/config.* 仅经 onEvent(UI/宿主行为,不进消息流)。
//   - 附件字节落盘 <stateDir>/inbox/<channel>/<date>/<messageId>-<safeName>,Doc 只存元数据。
// 外发红线: send/simulateInbound/markRead/config 写操作仅 service API(宿主/UI 调用);
//   AI 外发必须走 draft-gate 审批后由宿主调 send。模型工具只读(channel_list/channel_history)。

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { copyJson, type Context } from '@earendil-works/chord'
import {
  defineDoc,
  defineExtension,
  defineTool,
  type Extension,
  type Harness,
  type Tx,
} from '@earendil-works/pi-durable'
// 治理类型本地 type alias:官方 Doc 泛型约束 JsonObject,interface 无隐式索引签名、
// type alias 有;字段与旧 message-gateway.ts 逐字一致,M2 删旧模块后本模块即单一真相源。
// MessageGatewayEvent 旧版已导出,native 版本地重定义(结构逐字一致)。

/** 渠道目录项(对齐星轨 IM_CHANNELS:brandName/icon 展示字段 + 配置状态) */
export type ChannelDescriptor = {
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

/** 入站附件元数据(原始字节落盘,Doc 只存路径/大小/类型) */
export type InboxAttachment = {
  name: string
  /** 本地绝对路径(正斜杠) */
  path: string
  mime?: string
  size: number
}

/** 宿主/UI 传入的附件(已解码为 Buffer) */
export type InboxAttachmentInput = {
  name: string
  data: Buffer
  mime?: string
}

export type InboxMessage = {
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

const PLAIN = { omitUndefinedProperties: true } as const

// ---------------------------------------------------------------------------
// 缺省渠道目录(三平台 mock 占位;宿主可注入覆盖)
// ---------------------------------------------------------------------------

export const DEFAULT_CHANNELS: ChannelDescriptor[] = [
  { id: 'whatsapp', brandName: 'WhatsApp', icon: 'whatsapp', status: 'mock' },
  { id: 'wecom', brandName: '企业微信', icon: 'wecom', status: 'mock' },
  { id: 'slack', brandName: 'Slack', icon: 'slack', status: 'mock' },
]

// ---------------------------------------------------------------------------
// 消息/水位线/配置 统一真相源:session 单例 Doc
// ---------------------------------------------------------------------------

type MessageGatewayStoreState = {
  /** 全局单调消息序号(m-N;跨渠道全局递增) */
  seq: number
  /** channel → 消息数组(时间正序,旧→新) */
  boxes: Record<string, InboxMessage[]>
  /** channel → 已读水位线(unread = in 方向 seq > 水位线的消息数) */
  readSeq: Record<string, number>
  /** 全局默认配置(General 层;键值业务语义由插件定义,底座不解释) */
  globalConfig: Record<string, string>
  /** channel → 渠道覆盖(Per Channel 层) */
  channelOverrides: Record<string, Record<string, string>>
}

function emptyStore(): MessageGatewayStoreState {
  return { seq: 0, boxes: {}, readSeq: {}, globalConfig: {}, channelOverrides: {} }
}

/** readStore 兜底快照(Doc 不存在时 = 首建种子状态) */
function seedStore(opts: NativeMessageGatewayOptions): MessageGatewayStoreState {
  return { ...emptyStore(), globalConfig: { ...(opts.agentConfig ?? {}) } }
}

export const MessageGatewayStoreDoc = defineDoc<MessageGatewayStoreState>({
  kind: 'ar.message.gateway.store',
  version: 1,
  scope: 'session',
  // Doc initial 固定空 store(模块级单次注册,不捕获工厂参数);
  // agentConfig 种子由工厂构造时事务内首建检测写入(见 createMessageGatewayNative)
  initial: emptyStore,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.message.gateway.store: 无法迁移版本 ${fromVersion}`)
    return value as MessageGatewayStoreState
  },
})

// ---------------------------------------------------------------------------
// service 接口(旧 MessageGateway 形状;Doc 事务化后查询/变更方法均 async)
// ---------------------------------------------------------------------------

export interface NativeMessageGatewayOptions {
  stateDir: string
  /** 附件落盘根目录;缺省 <stateDir>/inbox */
  inboxDir?: string
  /** 渠道目录覆盖(宿主注入真实渠道);缺省三平台 mock 占位 */
  channels?: ChannelDescriptor[]
  /** 全局默认配置种子(v5 吸收点 15:General 层;仅 Doc 首建时生效,持久化状态优先) */
  agentConfig?: Record<string, string>
  /** 事件回调(异常不阻断主流程,只记账) */
  onEvent?: (event: MessageGatewayEvent) => void
}

export interface NativeMessageGatewayService {
  /** 渠道目录(注入优先,缺省三平台 mock) */
  channels(): ChannelDescriptor[]
  /** 渠道最近消息(时间正序,旧→新);limit 默认 50 */
  history(channel: string, limit?: number): Promise<InboxMessage[]>
  /** 外发(direction='out')—— 仅宿主/UI 调用;未知渠道抛错;AI 外发走 draft-gate */
  send(channel: string, text: string, peer?: string): Promise<InboxMessage>
  /** 模拟入站(direction='in';mock 阶段测试/演示用)—— 仅宿主/UI 调用;
   *  附件原始字节落盘到 <stateDir>/inbox/<channel>/<date>/,Doc 只存元数据 */
  simulateInbound(channel: string, text: string, peer?: string, files?: InboxAttachmentInput[]): Promise<InboxMessage>
  /** 未读数 = 该渠道 seq > 水位线的入站消息数 */
  unread(channel: string): Promise<number>
  /** 推进水位线到该渠道当前最大 seq —— 仅宿主/UI 调用(已读是 UI 行为) */
  markRead(channel: string): Promise<void>
  /** 全局默认配置(General 层;浅拷贝返回) */
  getGlobalConfig(): Promise<Record<string, string>>
  /** 修改全局默认(merge patch) —— 仅宿主/UI 调用(配置是宿主管辖,不作模型工具) */
  setGlobalConfig(patch: Record<string, string>): Promise<void>
  /** 渠道覆盖(Per Channel 层;merge patch) —— 仅宿主/UI 调用;未知渠道抛错 */
  setChannelConfig(channel: string, patch: Record<string, string>): Promise<void>
  /** 合并视图 = 全局默认 ← 渠道覆盖(浅合并;未覆盖键继承全局) */
  getChannelConfig(channel: string): Promise<Record<string, string>>
  /** 一键回归全局("Follow general again"):删除该渠道覆盖 —— 仅宿主/UI 调用 */
  followGeneral(channel: string): Promise<void>
  /** 模型工具(channel_list/channel_history;只读红线) */
  readonly extension: Extension
}

// ---------------------------------------------------------------------------
// 主闭包
// ---------------------------------------------------------------------------

export async function createMessageGatewayNative(
  harness: Harness,
  opts: NativeMessageGatewayOptions,
): Promise<NativeMessageGatewayService> {
  const context: Context = BACKGROUND_CONTEXT
  const messagesFile = join(opts.stateDir, 'messages.jsonl').replaceAll('\\', '/')
  const inboxDir = (opts.inboxDir ?? join(opts.stateDir, 'inbox')).replaceAll('\\', '/')
  const catalog = opts.channels ?? DEFAULT_CHANNELS
  const catalogIds = new Set(catalog.map((c) => c.id))

  const storeDoc = MessageGatewayStoreDoc

  function append(event: MessageGatewayEvent): void {
    try {
      mkdirSync(dirname(messagesFile), { recursive: true })
      appendFileSync(messagesFile, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存状态(对齐 task-queue-native 容错);元数据真相源在官方 Doc
    }
  }

  /** 仅回调不落盘(channel.read/config.* 是 UI/宿主行为,不进消息事件流) */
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

  /** 元数据事务:tx.doc 直改(官方 Draft 语义),copyJson 快照离开事务 */
  function mutate<T>(change: (store: MessageGatewayStoreState) => T | Promise<T>): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(storeDoc)
      return change(doc)
    }, context)
  }

  async function readStore(): Promise<MessageGatewayStoreState> {
    const snapshot = await harness.snapshot(storeDoc, context)
    return snapshot ?? seedStore(opts)
  }

  // agentConfig 种子:仅 Doc 首建(全空 store)时写入;持久化状态优先。
  // setGlobalConfig 是 merge patch 只增不删,「seq=0 且消息/水位线/配置全空」
  // 是可靠首建信号;agentConfig 为空对象时跳过(等价无种子)。
  if (opts.agentConfig && Object.keys(opts.agentConfig).length > 0) {
    await mutate((store) => {
      if (
        store.seq === 0 &&
        Object.keys(store.boxes).length === 0 &&
        Object.keys(store.readSeq).length === 0 &&
        Object.keys(store.globalConfig).length === 0 &&
        Object.keys(store.channelOverrides).length === 0
      ) {
        store.globalConfig = { ...(opts.agentConfig ?? {}) }
      }
      return undefined
    })
  }

  /** 附件落盘:字节写 <inboxDir>/<channel>/<date>/<messageId>-<safeName>,返回元数据 */
  function saveAttachment(channel: string, messageId: string, file: InboxAttachmentInput): InboxAttachment {
    const date = new Date().toISOString().slice(0, 10)
    const dir = join(inboxDir, channel, date)
    mkdirSync(dir, { recursive: true })
    const safe = String(file.name || 'file').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80) || 'file'
    const path = join(dir, `${messageId}-${safe}`).replaceAll('\\', '/')
    writeFileSync(path, file.data)
    return { name: file.name, path, ...(file.mime ? { mime: file.mime } : {}), size: file.data.length }
  }

  /** 外发通用路径:事务内分配 seq + 入箱,事务外发事件 */
  async function record(channel: string, direction: 'in' | 'out', text: string, peer?: string): Promise<InboxMessage> {
    requireChannel(channel)
    const message = await mutate((store) => {
      store.seq += 1
      const msg: InboxMessage = {
        id: `m-${store.seq}`,
        channel,
        direction,
        peer: peer ?? 'local',
        text,
        at: Date.now(),
        seq: store.seq,
      }
      const box = store.boxes[channel] ?? (store.boxes[channel] = [])
      box.push(msg)
      return copyJson(msg, PLAIN) as InboxMessage
    })
    emit({ time: message.at, kind: direction === 'in' ? 'message.received' : 'message.sent', message })
    return message
  }

  function channels(): ChannelDescriptor[] {
    return catalog.map((c) => ({ ...c, ...(c.binding ? { binding: { ...c.binding } } : {}) }))
  }

  async function history(channel: string, limit = 50): Promise<InboxMessage[]> {
    requireChannel(channel)
    const store = await readStore()
    const box = store.boxes[channel] ?? []
    return box.slice(-limit)
  }

  async function send(channel: string, text: string, peer?: string): Promise<InboxMessage> {
    return record(channel, 'out', text, peer)
  }

  async function simulateInbound(
    channel: string,
    text: string,
    peer?: string,
    files: InboxAttachmentInput[] = [],
  ): Promise<InboxMessage> {
    requireChannel(channel)
    // 附件字节须先落盘(元数据 path 随消息入箱):事务内分配 id → 同步落附件 → 入箱,
    // 单事务保证 id 与附件命名一致;IO 失败整体回滚(孤儿附件文件无害)
    const message = await mutate((store) => {
      store.seq += 1
      const messageId = `m-${store.seq}`
      const attachments = files.map((file) => saveAttachment(channel, messageId, file))
      const msg: InboxMessage = {
        id: messageId,
        channel,
        direction: 'in',
        peer: peer ?? 'local',
        text,
        at: Date.now(),
        seq: store.seq,
        ...(attachments.length > 0 ? { attachments } : {}),
      }
      const box = store.boxes[channel] ?? (store.boxes[channel] = [])
      box.push(msg)
      return copyJson(msg, PLAIN) as InboxMessage
    })
    emit({ time: message.at, kind: 'message.received', message })
    return message
  }

  async function unread(channel: string): Promise<number> {
    const store = await readStore()
    const watermark = store.readSeq[channel] ?? 0
    const box = store.boxes[channel] ?? []
    return box.filter((m) => m.direction === 'in' && m.seq > watermark).length
  }

  async function markRead(channel: string): Promise<void> {
    requireChannel(channel)
    // 水位线已进官方 Doc(旧 channel-read.json 由 Doc 取代);事件仅经 onEvent 广播,
    // 不进 messages.jsonl(消息流只存双向消息,规避无关事件混入审计流)
    const lastSeq = await mutate((store) => {
      const box = store.boxes[channel] ?? []
      const last = box.length > 0 ? box[box.length - 1]!.seq : 0
      store.readSeq[channel] = last
      return last
    })
    notify({ time: Date.now(), kind: 'channel.read', channel, lastReadSeq: lastSeq })
  }

  // -------------------------------------------------------------------------
  // 配置继承(v5 吸收点 15):全局默认 → 渠道覆盖 → 一键回归。
  // 状态进官方 Doc(旧 channel-config.json 由 Doc 取代);config 事件仅经 onEvent(不进 messages.jsonl);
  // 配置修改仅宿主/UI(不作模型工具)。
  // -------------------------------------------------------------------------

  async function getGlobalConfig(): Promise<Record<string, string>> {
    const store = await readStore()
    return { ...store.globalConfig }
  }

  async function setGlobalConfig(patch: Record<string, string>): Promise<void> {
    const config = await mutate((store) => {
      store.globalConfig = { ...store.globalConfig, ...patch }
      return copyJson(store.globalConfig, PLAIN) as Record<string, string>
    })
    notify({ time: Date.now(), kind: 'config.global.updated', config: { ...config } })
  }

  async function setChannelConfig(channel: string, patch: Record<string, string>): Promise<void> {
    requireChannel(channel)
    const override = await mutate((store) => {
      const merged = { ...(store.channelOverrides[channel] ?? {}), ...patch }
      store.channelOverrides[channel] = merged
      return copyJson(merged, PLAIN) as Record<string, string>
    })
    notify({ time: Date.now(), kind: 'config.channel.updated', channel, override: { ...override } })
  }

  async function getChannelConfig(channel: string): Promise<Record<string, string>> {
    requireChannel(channel)
    const store = await readStore()
    return { ...store.globalConfig, ...(store.channelOverrides[channel] ?? {}) }
  }

  async function followGeneral(channel: string): Promise<void> {
    requireChannel(channel)
    // 官方 Doc draft 代理对 delete 拦截未验证:普通对象展开拷贝后删 key,再整体赋值
    // (对齐 draft-gate-native 的 rendered 整体替换模式),事务内 key 真删除
    await mutate((store) => {
      const next = { ...store.channelOverrides }
      delete next[channel]
      store.channelOverrides = next
      return undefined
    })
    notify({ time: Date.now(), kind: 'config.channel.reverted', channel })
  }

  // -------------------------------------------------------------------------
  // 模型工具(只读红线:send/simulateInbound/markRead/config 写操作不在此 —— 宿主/UI 专用)
  // -------------------------------------------------------------------------

  const channelListTool = defineTool({
    name: 'channel_list',
    description: '列出消息渠道目录(含各渠道未读数与配置状态;只读)',
    parameters: Type.Object({}),
    async execute() {
      const lines = await Promise.all(
        catalog.map(async (c) => {
          const parts = [`id=${c.id}`, `name=${c.brandName}`, `status=${c.status}`, `unread=${await unread(c.id)}`]
          return parts.join(' ')
        }),
      )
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
      const items = await history(args.channel, args.limit ?? 50)
      if (items.length === 0) return { output: [{ type: 'text', text: '(该渠道暂无消息)' }] }
      const text = items
        .map((m) => `[${new Date(m.at).toISOString()}] ${m.direction === 'in' ? m.peer : 'me'}: ${m.text}`)
        .join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({
    name: 'message-gateway-native',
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
