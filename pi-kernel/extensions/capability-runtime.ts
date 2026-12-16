// extensions/capability-runtime.ts — 能力运行时(durable 版,PLAN-v3 M2)。
// 商业模式 = 卖能力 token:模型轮次按 AssistantMessage.usage 计量(GenerationTask.afterResponse 钩子),
// 按日落盘 capability-tokens/<date>.jsonl,重启回读恢复账本;budgetTokensPerDay 超限后数据工具拒绝执行。
// data_pull / data_upload 免审(不进写名单):append-only 落数据总线,总线本身即审计。
// v0.9 plugins/capability-runtime.ts + plugins/data-bus.ts 语义平移:
//   DataBus 改纯闭包(onWarn 回调替代内核 logger);计量挂点改 afterResponse(原内核事件 model/response);
//   工具参数 JsonSchemaField → typebox;返回 {text, details} → {output, details}。

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type, type AssistantMessage } from '@earendil-works/pi-ai'
import { GenerationTask, defineExtension, defineTool, hook, type Extension } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 数据总线(纯闭包):持久化 JSONL + topic 路由 + 回放
// ---------------------------------------------------------------------------

export interface DataBusMessage {
  id: number
  topic: string
  payload: unknown
  at: string
  source?: string
}

export type DataBusHandler = (message: DataBusMessage) => void | Promise<void>

export interface DataBusService {
  /** 发布消息:追加落盘 → 按订阅模式投递 */
  publish(topic: string, payload: unknown, source?: string): DataBusMessage
  /** 订阅:支持精确 topic、前缀通配(channel.*)、全量(*);返回退订函数 */
  subscribe(pattern: string, handler: DataBusHandler): () => void
  /** 回放:按模式取历史消息,sinceId 之后补课(新消费者启动时补课用) */
  replay(pattern: string, sinceId?: number): DataBusMessage[]
  /** 最近消息(投影/调试用) */
  tail(limit: number): DataBusMessage[]
  /** topic 分布统计 */
  stats(): { total: number; topics: Array<{ topic: string; count: number; lastAt: string }> }
}

export interface DataBusOptions {
  /** 消息日志文件(JSONL append-only);默认不落盘(纯内存) */
  file?: string
  /** 内存缓冲上限,超出丢弃最旧;默认 1000 */
  bufferLimit?: number
  /** 启动时是否从文件回放历史(恢复序号与缓冲);默认 true */
  replayOnStart?: boolean
  /** 警告回调(落盘失败/订阅者异常);替代 v0.9 内核 logger */
  onWarn?: (message: string) => void
  /** posture 管控(QM 安全文件式):订阅/回放的 topic 允许清单;配置后越权订阅 403 */
  allowedTopics?: string[]
}

function topicMatches(pattern: string, topic: string): boolean {
  if (pattern === '*' || pattern === topic) return true
  if (pattern.endsWith('.*')) return topic.startsWith(pattern.slice(0, -1))
  return false
}

/** 订阅 pattern 是否命中允许清单(精确/前缀通配可命中清单内 topic;'*' 仅当清单含 '*' 放行) */
function patternAllowed(pattern: string, allowedTopics: string[]): boolean {
  if (allowedTopics.length === 0) return false
  if (allowedTopics.includes('*')) return true
  if (allowedTopics.includes(pattern)) return true
  if (pattern.endsWith('.*')) {
    const prefix = pattern.slice(0, -1)
    return allowedTopics.some((t) => t === prefix || t.startsWith(prefix))
  }
  return false
}

export function createDataBus(opts: DataBusOptions = {}): DataBusService {
  const onWarn = opts.onWarn ?? (() => {})
  let nextId = 1
  const buffer: DataBusMessage[] = []
  const subscribers = new Map<number, { pattern: string; handler: DataBusHandler }>()
  let subscriberSeq = 0

  /** posture:配置了允许清单时,越权订阅/回放一律 403(QM 安全文件语义) */
  function assertSubscribable(pattern: string): void {
    if (!opts.allowedTopics || opts.allowedTopics.length === 0) return
    if (!patternAllowed(pattern, opts.allowedTopics)) {
      throw new Error(`订阅越权(403):「${pattern}」不在 allowedTopics 允许清单内(QM posture)`)
    }
  }

  if (opts.replayOnStart !== false && opts.file && existsSync(opts.file)) {
    try {
      for (const line of readFileSync(opts.file, 'utf8').split('\n')) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const msg = JSON.parse(trimmed) as DataBusMessage
          buffer.push(msg)
          if (msg.id >= nextId) nextId = msg.id + 1
        } catch {
          // 半行(并发写入):跳过
        }
      }
      const limit = opts.bufferLimit ?? 1000
      while (buffer.length > limit) buffer.shift()
    } catch {
      // 回读失败不阻断启动
    }
  }

  return {
    publish(topic, payload, source) {
      const message: DataBusMessage = { id: nextId++, topic, payload, at: new Date().toISOString(), source }
      buffer.push(message)
      const limit = opts.bufferLimit ?? 1000
      while (buffer.length > limit) buffer.shift()
      if (opts.file) {
        try {
          mkdirSync(dirname(opts.file), { recursive: true })
          appendFileSync(opts.file, `${JSON.stringify(message)}\n`, 'utf8')
        } catch (error) {
          onWarn(`databus 落盘失败(topic=${topic}):${String(error)}`)
        }
      }
      for (const sub of subscribers.values()) {
        if (!topicMatches(sub.pattern, topic)) continue
        try {
          void sub.handler(message)
        } catch (error) {
          onWarn(`databus 订阅者异常(pattern=${sub.pattern}):${String(error)}`)
        }
      }
      return message
    },
    subscribe(pattern, handler) {
      assertSubscribable(pattern)
      const id = ++subscriberSeq
      subscribers.set(id, { pattern, handler })
      return () => subscribers.delete(id)
    },
    replay(pattern, sinceId = 0) {
      assertSubscribable(pattern)
      return buffer.filter((m) => m.id > sinceId && topicMatches(pattern, m.topic))
    },
    tail(limit) {
      if (opts.allowedTopics && opts.allowedTopics.length > 0 && !opts.allowedTopics.includes('*')) {
        throw new Error('订阅越权(403):posture 已配置,tail(全量)仅当允许清单含 "*"')
      }
      return buffer.slice(-limit)
    },
    stats() {
      const byTopic = new Map<string, { count: number; lastAt: string }>()
      for (const m of buffer) {
        const cur = byTopic.get(m.topic) ?? { count: 0, lastAt: m.at }
        cur.count++
        cur.lastAt = m.at
        byTopic.set(m.topic, cur)
      }
      return {
        total: buffer.length,
        topics: [...byTopic.entries()]
          .map(([topic, v]) => ({ topic, count: v.count, lastAt: v.lastAt }))
          .sort((a, b) => b.count - a.count),
      }
    },
  }
}

// ---------------------------------------------------------------------------
// 数据格式嗅探与解析(v0.9 纯函数平移)
// ---------------------------------------------------------------------------

type DataFormat = 'json' | 'jsonl' | 'csv' | 'text'
const FORMATS: readonly DataFormat[] = ['json', 'jsonl', 'csv', 'text']

function localDate(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function parseCsv(text: string): Array<Record<string, string>> {
  const firstLine = text.split(/\r?\n/)[0] ?? ''
  const commas = (firstLine.match(/,/g) ?? []).length
  const semicolons = (firstLine.match(/;/g) ?? []).length
  const tabs = (firstLine.match(/\t/g) ?? []).length
  const sep = commas >= semicolons && commas >= tabs ? ',' : semicolons >= tabs ? ';' : '\t'
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? ''
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
        }
      } else {
        field += c
      }
    } else if (c === '"') {
      quoted = true
    } else if (c === sep) {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      row.push(field)
      field = ''
      rows.push(row)
      row = []
    } else if (c !== '\r') {
      field += c
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  const header = (rows[0] ?? []).map((h) => h.trim())
  const records: Array<Record<string, string>> = []
  for (const r of rows.slice(1)) {
    if (r.every((cell) => cell.trim() === '')) continue
    const record: Record<string, string> = {}
    header.forEach((key, idx) => {
      record[key] = r[idx] ?? ''
    })
    records.push(record)
  }
  return records
}

function detectFormat(raw: string): DataFormat {
  const trimmed = raw.trim()
  if (trimmed.length > 0) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      // 非 JSON,继续嗅探
    }
  }
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lines.length > 1 && lines.every((l) => l.startsWith('{') && l.endsWith('}'))) {
    try {
      for (const l of lines) JSON.parse(l)
      return 'jsonl'
    } catch {
      // 非 JSONL,继续嗅探
    }
  }
  if (lines.length >= 2 && /[,;\t]/.test(lines[0] ?? '')) return 'csv'
  return 'text'
}

function parsePayload(raw: string, forced?: string): { format: DataFormat; data: unknown; count: number } {
  const format = (forced ?? detectFormat(raw)) as DataFormat
  if (!FORMATS.includes(format)) throw new Error(`不支持的数据格式:${String(format)}(可用 json/jsonl/csv/text)`)
  if (format === 'json') {
    const data = JSON.parse(raw) as unknown
    return { format, data, count: Array.isArray(data) ? data.length : 1 }
  }
  if (format === 'jsonl') {
    const data = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => JSON.parse(l) as unknown)
    return { format, data, count: data.length }
  }
  if (format === 'csv') {
    const data = parseCsv(raw)
    return { format, data, count: data.length }
  }
  return { format, data: raw, count: 1 }
}

// ---------------------------------------------------------------------------
// 能力运行时装配
// ---------------------------------------------------------------------------

export interface CapabilityRuntimeOptions {
  stateDir: string
  /** 每日 token 预算上限;0 = 不设预算(仅账本显示);>0 时超限后数据工具拒绝执行 */
  budgetTokensPerDay?: number
  /** 测试注入 mock 用 */
  fetchImpl?: typeof fetch
  /** 单次数据体量上限(字节),默认 8MB */
  maxBytes?: number
}

export interface CapabilityMetricsSnapshot {
  requests: number
  tokens: number
  cost: number
  agents: number
  budget: { used: number; limit: number }
  trend: Array<{ t: string; requests: number; tokens: number }>
}

export interface CapabilityRuntime {
  readonly extension: Extension
  readonly dataBus: DataBusService
  readonly metrics: {
    snapshot(): CapabilityMetricsSnapshot
    overBudget(): boolean
  }
  /** 数据工具免审(不进写名单),恒为空 */
  readonly writeTools: readonly string[]
}

type DataIngestDetails = {
  id: number
  topic: string
  format: DataFormat
  count: number
  bytes: number
}

export function createCapabilityRuntime(opts: CapabilityRuntimeOptions): CapabilityRuntime {
  const maxBytes = opts.maxBytes ?? 8 * 1024 * 1024
  const budgetLimit = opts.budgetTokensPerDay ?? 0
  const fetchImpl = opts.fetchImpl ?? fetch
  const tokensDir = join(opts.stateDir, 'capability-tokens').replaceAll('\\', '/')
  const bus = createDataBus({
    file: join(opts.stateDir, 'databus.jsonl').replaceAll('\\', '/'),
  })

  // --- 用量账本:启动回读全部日账本,afterResponse 增量记账 ---
  const daily = new Map<string, { requests: number; tokens: number }>()
  let totalRequests = 0
  let totalTokens = 0
  try {
    if (existsSync(tokensDir)) {
      for (const file of readdirSync(tokensDir)) {
        if (!/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(file)) continue
        const date = file.slice(0, 10)
        const day = daily.get(date) ?? { requests: 0, tokens: 0 }
        daily.set(date, day)
        for (const line of readFileSync(join(tokensDir, file), 'utf8').split('\n')) {
          const trimmed = line.trim()
          if (!trimmed) continue
          try {
            const entry = JSON.parse(trimmed) as { tokens?: number }
            totalRequests += 1
            totalTokens += entry.tokens ?? 0
            day.requests += 1
            day.tokens += entry.tokens ?? 0
          } catch {
            // 半行(并发写入):跳过
          }
        }
      }
    }
  } catch {
    // 回读失败不阻断启动
  }

  function recordUsage(message: AssistantMessage): void {
    const usage = message.usage
    if (!usage) return
    const inputTokens = usage.input ?? 0
    const outputTokens = usage.output ?? 0
    const used = inputTokens + outputTokens
    totalRequests += 1
    totalTokens += used
    const today = localDate()
    const day = daily.get(today) ?? { requests: 0, tokens: 0 }
    day.requests += 1
    day.tokens += used
    daily.set(today, day)
    try {
      mkdirSync(tokensDir, { recursive: true })
      appendFileSync(
        join(tokensDir, `${today}.jsonl`),
        `${JSON.stringify({
          time: new Date().toISOString(),
          model: [message.provider, message.model].filter(Boolean).join('/'),
          inputTokens,
          outputTokens,
          tokens: used,
        })}\n`,
      )
    } catch {
      // 计量落盘失败不阻断模型轮次
    }
  }

  function snapshot(): CapabilityMetricsSnapshot {
    const dates = [...daily.keys()].sort().slice(-14)
    return {
      requests: totalRequests,
      tokens: totalTokens,
      cost: 0,
      agents: 0,
      budget: { used: daily.get(localDate())?.tokens ?? 0, limit: budgetLimit },
      trend: dates.map((t) => ({ t, requests: daily.get(t)?.requests ?? 0, tokens: daily.get(t)?.tokens ?? 0 })),
    }
  }

  function overBudget(): boolean {
    if (budgetLimit <= 0) return false
    return (daily.get(localDate())?.tokens ?? 0) >= budgetLimit
  }

  function assertBudget(): void {
    if (overBudget()) {
      throw new Error(`今日能力 token 已达预算上限(${budgetLimit}),数据工具暂停;次日自动恢复或上调预算。`)
    }
  }

  function ingest(raw: string, forced: string | undefined, source: string, topic: string): DataIngestDetails {
    const { format, data, count } = parsePayload(raw, forced)
    const message = bus.publish(topic, { source, format, bytes: raw.length, count, data }, 'capability-runtime')
    return { id: message.id, topic, format, count, bytes: raw.length }
  }

  const dataPull = defineTool({
    name: 'data_pull',
    description: '从 URL 或本地文件拉取数据,自动识别格式(json/jsonl/csv/text)并落入数据总线',
    parameters: Type.Object({
      source: Type.String({ description: '数据来源:https?:// URL 或本地文件路径' }),
      topic: Type.Optional(Type.String({ description: '数据总线主题,默认 data.pull' })),
      format: Type.Optional(Type.String({ description: '强制指定格式:json/jsonl/csv/text;缺省自动识别' })),
    }),
    async execute(args) {
      assertBudget()
      const source = args.source
      if (!source) throw new Error('数据下拉失败:source 不能为空')
      const topic = args.topic || 'data.pull'
      const forced = args.format
      let raw: string
      if (/^https?:\/\//i.test(source)) {
        const res = await fetchImpl(source)
        if (!res.ok) throw new Error(`数据下拉失败:HTTP ${res.status}`)
        const buf = await res.arrayBuffer()
        if (buf.byteLength > maxBytes) throw new Error(`数据下拉失败:响应超过 ${maxBytes} 字节上限`)
        raw = new TextDecoder().decode(buf)
      } else {
        if (!existsSync(source)) throw new Error(`数据下拉失败:文件不存在(${source})`)
        if (statSync(source).size > maxBytes) throw new Error(`数据下拉失败:文件超过 ${maxBytes} 字节上限`)
        raw = readFileSync(source, 'utf8')
      }
      const details = ingest(raw, forced, source, topic)
      return {
        output: [{
          type: 'text' as const,
          text: `已收进数据总线:格式 ${details.format},${details.count} 条记录(topic=${details.topic},序号 #${details.id})`,
        }],
        details,
      }
    },
  })

  const dataUpload = defineTool({
    name: 'data_upload',
    description: '上传一段内容或本地文件,自动识别格式(json/jsonl/csv/text)并落入数据总线',
    parameters: Type.Object({
      content: Type.Optional(Type.String({ description: '内联数据内容(与 file 二选一)' })),
      file: Type.Optional(Type.String({ description: '本地文件路径(与 content 二选一)' })),
      topic: Type.Optional(Type.String({ description: '数据总线主题,默认 data.upload' })),
      format: Type.Optional(Type.String({ description: '强制指定格式:json/jsonl/csv/text;缺省自动识别' })),
    }),
    async execute(args) {
      assertBudget()
      const topic = args.topic || 'data.upload'
      const forced = args.format
      let raw: string
      let source: string
      if (args.content && args.content.length > 0) {
        if (args.content.length > maxBytes) throw new Error(`数据上传失败:内容超过 ${maxBytes} 字节上限`)
        raw = args.content
        source = '(inline)'
      } else {
        const file = args.file ?? ''
        if (!file) throw new Error('数据上传失败:content 与 file 必须二选一')
        if (!existsSync(file)) throw new Error(`数据上传失败:文件不存在(${file})`)
        if (statSync(file).size > maxBytes) throw new Error(`数据上传失败:文件超过 ${maxBytes} 字节上限`)
        raw = readFileSync(file, 'utf8')
        source = file
      }
      const details = ingest(raw, forced, source, topic)
      return {
        output: [{
          type: 'text' as const,
          text: `已收进数据总线:格式 ${details.format},${details.count} 条记录(topic=${details.topic},序号 #${details.id})`,
        }],
        details,
      }
    },
  })

  const extension: Extension = defineExtension({
    name: 'capability-runtime',
    tools: [dataPull, dataUpload],
    hooks: [
      hook(GenerationTask, {
        afterResponse(message) {
          recordUsage(message)
        },
      }),
    ],
  })

  return {
    extension,
    dataBus: bus,
    metrics: { snapshot, overBudget },
    writeTools: [],
  }
}
