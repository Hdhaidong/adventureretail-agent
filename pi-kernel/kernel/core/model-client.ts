// 分层:core(会话引擎)—— 对标 codex-rs 的 codex-core crate(ModelClient/ModelClientSession)。
// 零依赖纯类:传输协议 OpenAI 兼容,fetch 可注入,可独立测试。
export interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  /** assistant 消息携带的工具调用请求(function calling) */
  toolCalls?: ModelToolCall[]
  /** tool 消息回指的调用 id */
  toolCallId?: string
  /** tool 消息对应的工具名(便于人工读日志) */
  toolName?: string
}

export interface ModelToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

/** 传给模型的工具声明(JSON Schema 风格,OpenAI function calling 协议) */
export interface ModelToolSpec {
  type: 'function'
  function: {
    name: string
    description: string
    parameters?: Record<string, unknown>
  }
}

export interface ModelCompleteRequest {
  messages: ModelMessage[]
  tools?: ModelToolSpec[]
  toolChoice?: 'auto' | 'none'
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
}

export interface ModelResult {
  text: string
  /** 'tool_calls' = 模型请求调用工具;'stop' = 最终回复 */
  finishReason?: string
  toolCalls?: ModelToolCall[]
  usage?: { inputTokens?: number; outputTokens?: number }
}

export interface ModelSessionUsage {
  requests: number
  retries: number
  inputTokens: number
  outputTokens: number
}

export interface ModelClientOptions {
  /** OpenAI 兼容端点根地址,如 https://api.openai.com/v1 */
  baseUrl: string
  apiKey?: string
  model: string
  /** 测试注入;默认全局 fetch */
  fetchImpl?: typeof fetch
  /** 重试次数上限(不含首发),默认 2 */
  maxRetries?: number
  /** 退避基数(毫秒),默认 500 */
  retryBaseMs?: number
  /** 退避随机抖动上限(毫秒),默认 200 */
  retryJitterMs?: number
  /** 单次请求超时(毫秒),默认 120s */
  timeoutMs?: number
  /** 事件上报(内核接到总线:model/request|retry|response|error) */
  onEvent?: (type: string, payload: unknown) => void
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504])

function backoffMs(base: number, jitter: number, attempt: number): number {
  return base * 2 ** attempt + Math.floor(Math.random() * jitter)
}

function retryAfterMs(res: Response): number | null {
  const raw = res.headers.get('retry-after')
  if (!raw) return null
  const seconds = Number.parseFloat(raw)
  if (Number.isFinite(seconds)) return Math.max(0, seconds) * 1000
  return null
}

/** SSE 行迭代器:按 \n 切行,兼容 \r\n 与末尾无换行的残行 */
async function* sseLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let index: number
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).replace(/\r$/, '')
      buffer = buffer.slice(index + 1)
      yield line
    }
  }
  if (buffer.trim()) yield buffer.replace(/\r$/, '')
}

/**
 * 模型客户端(吸收 codex-rs ModelClient / ModelClientSession 的分层):
 *  - ModelClient 为会话级配置载体(baseUrl/密钥/模型/退避参数);
 *  - ModelClientSession 为回合级会话:一次回合内的请求/重试/用量聚合,
 *    回合结束即弃 —— 与内核 Session/Turn 的生命周期对齐。
 * 传输走 OpenAI 兼容的 chat/completions + SSE 流式;
 * 429/5xx/网络错误按指数退避重试(Retry-After 优先),4xx 直接失败;
 * 事件全量上报(model/*),接总线后进审计。
 */
export class ModelClient {
  constructor(readonly opts: ModelClientOptions) {}

  session(): ModelClientSession {
    return new ModelClientSession(this)
  }
}

export class ModelClientSession {
  private readonly usage: ModelSessionUsage = { requests: 0, retries: 0, inputTokens: 0, outputTokens: 0 }
  private readonly fetchImpl: typeof fetch

  constructor(private readonly client: ModelClient) {
    this.fetchImpl = client.opts.fetchImpl ?? fetch
  }

  getUsage(): Readonly<ModelSessionUsage> {
    return { ...this.usage }
  }

  async complete(req: ModelCompleteRequest, onDelta?: (delta: string) => void): Promise<ModelResult> {
    const opts = this.client.opts
    const maxRetries = opts.maxRetries ?? 2
    const retryBaseMs = opts.retryBaseMs ?? 500
    const retryJitterMs = opts.retryJitterMs ?? 200
    const timeoutMs = opts.timeoutMs ?? 120_000
    const url = `${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`

    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      const onOuterAbort = () => controller.abort()
      req.signal?.addEventListener('abort', onOuterAbort, { once: true })
      let delayMs: number | null = null
      let failure: string | null = null
      let res: Response | null = null
      try {
        this.usage.requests++
        this.emit('model/request', { model: opts.model, attempt, messageCount: req.messages.length })
        res = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(opts.apiKey ? { authorization: `Bearer ${opts.apiKey}` } : {}),
          },
          body: JSON.stringify({
            model: opts.model,
            messages: req.messages.map(serializeMessage),
            ...(req.tools?.length ? { tools: req.tools, tool_choice: req.toolChoice ?? 'auto' } : {}),
            ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
            ...(req.maxTokens !== undefined ? { max_tokens: req.maxTokens } : {}),
            stream: true,
          }),
          signal: controller.signal,
        })
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          failure = `HTTP ${res.status}${text ? `:${text.slice(0, 200)}` : ''}`
          if (RETRYABLE_STATUS.has(res.status) && attempt < maxRetries) {
            delayMs = retryAfterMs(res) ?? backoffMs(retryBaseMs, retryJitterMs, attempt)
          }
        }
      } catch (error) {
        // 外部 signal 中止:调用方主动取消,不重试直接抛
        if (req.signal?.aborted) throw error
        failure = String(error)
        if (attempt < maxRetries) delayMs = backoffMs(retryBaseMs, retryJitterMs, attempt)
      } finally {
        clearTimeout(timer)
        req.signal?.removeEventListener('abort', onOuterAbort)
      }

      if (res?.ok && res.body) {
        const result = await this.consumeStream(res.body, onDelta)
        this.usage.inputTokens += result.usage?.inputTokens ?? 0
        this.usage.outputTokens += result.usage?.outputTokens ?? estimateByChars(result.text)
        this.emit('model/response', {
          model: opts.model,
          finishReason: result.finishReason ?? null,
          usage: result.usage ?? null,
          retries: this.usage.retries,
        })
        return result
      }

      if (delayMs === null) {
        this.emit('model/error', { model: opts.model, attempt, error: failure })
        throw new Error(`模型请求失败(${opts.model}):${failure}`)
      }
      this.usage.retries++
      this.emit('model/retry', { model: opts.model, attempt, delayMs, error: failure })
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }

  private async consumeStream(body: ReadableStream<Uint8Array>, onDelta?: (delta: string) => void): Promise<ModelResult> {
    let text = ''
    let finishReason: string | undefined
    let usage: { inputTokens?: number; outputTokens?: number } | undefined
    /** 工具调用按 index 增量拼接:id/name 首帧出现,arguments 逐帧追加(OpenAI 流式协议) */
    const toolCallAcc = new Map<number, { id: string; name: string; args: string }>()
    for await (const line of sseLines(body)) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') break
      try {
        const chunk = JSON.parse(data) as {
          choices?: Array<{
            delta?: { content?: string; tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }> }
            finish_reason?: string | null
          }>
          usage?: { prompt_tokens?: number; completion_tokens?: number }
        }
        const choice = chunk.choices?.[0]
        const delta = choice?.delta?.content
        if (delta) {
          text += delta
          onDelta?.(delta)
        }
        for (const call of choice?.delta?.tool_calls ?? []) {
          const index = call.index ?? 0
          const acc = toolCallAcc.get(index) ?? { id: '', name: '', args: '' }
          if (call.id) acc.id = call.id
          if (call.function?.name) acc.name = call.function.name
          if (call.function?.arguments) acc.args += call.function.arguments
          toolCallAcc.set(index, acc)
        }
        if (choice?.finish_reason) finishReason = choice.finish_reason
        if (chunk.usage) {
          usage = {
            inputTokens: chunk.usage.prompt_tokens,
            outputTokens: chunk.usage.completion_tokens,
          }
        }
      } catch {
        // 单帧解析失败:跳过该帧,流式协议以 [DONE] 为准
      }
    }
    const toolCalls: ModelToolCall[] | undefined =
      toolCallAcc.size > 0
        ? [...toolCallAcc.entries()]
            .sort(([a], [b]) => a - b)
            .map(([, acc]) => ({ id: acc.id, type: 'function' as const, function: { name: acc.name, arguments: acc.args } }))
        : undefined
    return { text, finishReason, toolCalls, usage }
  }

  private emit(type: string, payload: unknown): void {
    try {
      this.client.opts.onEvent?.(type, payload)
    } catch {
      // 事件上报失败不影响请求本身
    }
  }
}

function estimateByChars(text: string): number {
  return Math.ceil(text.length / 4)
}

/** 序列化为 OpenAI 协议消息体:assistant 带 tool_calls,tool 带 tool_call_id */
function serializeMessage(msg: ModelMessage): Record<string, unknown> {
  if (msg.role === 'assistant' && msg.toolCalls?.length) {
    return {
      role: 'assistant',
      content: msg.content || null,
      tool_calls: msg.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.function.name, arguments: call.function.arguments },
      })),
    }
  }
  if (msg.role === 'tool') {
    return { role: 'tool', tool_call_id: msg.toolCallId, content: msg.content }
  }
  return { role: msg.role, content: msg.content }
}
