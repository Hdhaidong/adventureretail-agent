// kernel/core/mcp-client.ts — 自研 MCP（Model Context Protocol）客户端（对标 Monid「connect agent to every tool」，
// 但自研、不依赖竞品）。
// v1：JSON-RPC 2.0 协议（initialize / tools/list / tools/call）+ 传输抽象（stdio 子进程 / in-memory 可测）
//      + 工具适配（MCP 工具 → pi-kernel 工具面）。零业务：MCP 端点/工具语义由外部 server 决定。
// v2.4（对齐 Claude Desktop MCP 语义基准）：resources/prompts 四方法落地；HTTP/SSE 传输已具备
//      （createHttpMcpTransport,Streamable HTTP）；待做：JSON Schema → JsonSchemaField 全量转换。

import { spawn } from 'node:child_process'
import type { ToolDefinition } from '../types.ts'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export interface McpTool {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

export interface McpResource {
  uri: string
  name: string
  description?: string
  mimeType?: string
}

export interface McpResourceContents {
  contents: Array<{ uri: string; text?: string; mimeType?: string }>
}

export interface McpPrompt {
  name: string
  description?: string
  arguments?: Array<{ name: string; description?: string; required?: boolean }>
}

export interface McpPromptResult {
  description?: string
  messages: Array<{ role: string; content: { type: string; text?: string } }>
}

export interface McpCallResult {
  content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>
  isError?: boolean
}

/** 传输抽象：发送 JSON-RPC 请求并等待响应（按 id 关联），或发通知 */
export interface McpTransport {
  request(method: string, params?: Record<string, unknown>): Promise<unknown>
  notify(method: string, params?: Record<string, unknown>): void
  close(): Promise<void> | void
}

// ---------------------------------------------------------------------------
// 客户端
// ---------------------------------------------------------------------------

export class McpClient {
  constructor(private readonly transport: McpTransport) {}

  async initialize(): Promise<{ protocolVersion: string; serverInfo?: unknown; capabilities?: unknown }> {
    const resp = (await this.transport.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'pi-kernel', version: '1.3.0' },
    })) as { protocolVersion: string; serverInfo?: unknown; capabilities?: unknown }
    this.transport.notify('notifications/initialized', {})
    return resp
  }

  async listTools(): Promise<McpTool[]> {
    const resp = (await this.transport.request('tools/list', {})) as { tools?: McpTool[] }
    return resp.tools ?? []
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    return (await this.transport.request('tools/call', { name, arguments: args })) as McpCallResult
  }

  /** v2.4:resources 面(对齐 Claude Desktop MCP 语义基准) */
  async listResources(): Promise<McpResource[]> {
    const resp = (await this.transport.request('resources/list', {})) as { resources?: McpResource[] }
    return resp.resources ?? []
  }

  async readResource(uri: string): Promise<McpResourceContents> {
    const resp = (await this.transport.request('resources/read', { uri })) as Partial<McpResourceContents>
    return { contents: resp.contents ?? [] }
  }

  /** v2.4:prompts 面 */
  async listPrompts(): Promise<McpPrompt[]> {
    const resp = (await this.transport.request('prompts/list', {})) as { prompts?: McpPrompt[] }
    return resp.prompts ?? []
  }

  async getPrompt(name: string, args?: Record<string, string>): Promise<McpPromptResult> {
    const resp = (await this.transport.request('prompts/get', { name, ...(args ? { arguments: args } : {}) })) as Partial<McpPromptResult>
    return { ...(resp.description ? { description: resp.description } : {}), messages: resp.messages ?? [] }
  }

  async close(): Promise<void> {
    await this.transport.close()
  }
}

/** 把 MCP 调用结果压平成纯文本（pi-kernel 工具返回值约定 text） */
export function mcpResultText(result: McpCallResult): string {
  return result.content
    .map((part) => (part.type === 'text' ? part.text : `[image:${part.mimeType}]`))
    .join('\n')
}

// ---------------------------------------------------------------------------
// 传输实现
// ---------------------------------------------------------------------------

/** stdio 传输：spawn 子进程，newline-delimited JSON（JSONL）逐行请求/响应 */
export function createStdioMcpTransport(command: string, args: string[] = []): McpTransport {
  const proc = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] })
  let seq = 0
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  let buf = ''
  proc.stdout.on('data', (chunk: Buffer) => {
    buf += chunk.toString('utf8')
    let nl: number
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (!line) continue
      let msg: { id?: number; result?: unknown; error?: { message?: string } }
      try {
        msg = JSON.parse(line) as typeof msg
      } catch {
        continue // 非 JSON 行忽略（server 日志）
      }
      if (msg.id === undefined) continue
      const entry = pending.get(msg.id)
      if (!entry) continue
      pending.delete(msg.id)
      if (msg.error) entry.reject(new Error(msg.error.message ?? 'MCP 错误'))
      else entry.resolve(msg.result)
    }
  })
  return {
    request(method, params) {
      const id = ++seq
      const promise = new Promise<unknown>((resolve, reject) => {
        pending.set(id, { resolve, reject })
      })
      proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`)
      return promise
    },
    notify(method, params) {
      proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) })}\n`)
    },
    close() {
      proc.kill()
    },
  }
}

/** in-memory 传输（自测/离线联调）：用一个假 MCP server 对象，无需真实子进程；resources/prompts 可选提供 */
export function createInMemoryMcpTransport(server: {
  tools: McpTool[]
  call: (name: string, args: Record<string, unknown>) => Promise<unknown> | unknown
  resources?: McpResource[]
  readResource?: (uri: string) => Promise<unknown> | unknown
  prompts?: McpPrompt[]
  getPrompt?: (name: string, args?: Record<string, unknown>) => Promise<unknown> | unknown
}): McpTransport {
  return {
    async request(method, params) {
      if (method === 'initialize') {
        return { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fake-mcp', version: '0.0.0' } }
      }
      if (method === 'tools/list') return { tools: server.tools }
      if (method === 'tools/call') {
        const { name, arguments: args } = params as { name: string; arguments: Record<string, unknown> }
        const value = await server.call(name, args)
        return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] }
      }
      if (method === 'resources/list') {
        if (!server.resources) throw new Error('server 未实现 resources')
        return { resources: server.resources }
      }
      if (method === 'resources/read') {
        if (!server.readResource) throw new Error('server 未实现 resources/read')
        return await server.readResource((params as { uri: string }).uri)
      }
      if (method === 'prompts/list') {
        if (!server.prompts) throw new Error('server 未实现 prompts')
        return { prompts: server.prompts }
      }
      if (method === 'prompts/get') {
        if (!server.getPrompt) throw new Error('server 未实现 prompts/get')
        const { name, arguments: args } = params as { name: string; arguments?: Record<string, unknown> }
        return await server.getPrompt(name, args)
      }
      throw new Error(`未知 MCP 方法:${method}`)
    },
    notify() {},
    close() {},
  }
}

/**
 * HTTP 传输（Streamable HTTP,官方 Remote MCP 形态）：每次请求 POST 一条 JSON-RPC,
 * 响应按 content-type 解析——application/json 直读;text/event-stream 逐行抽 data: 帧找匹配 id。
 * headers 可注入鉴权(如 Authorization: Bearer ...)。v1 非流式请求-响应;notify 不发(无会话头要求的服务端可忽略)。
 */
export function createHttpMcpTransport(opts: { url: string; headers?: Record<string, string>; fetchImpl?: typeof fetch }): McpTransport {
  const doFetch = opts.fetchImpl ?? fetch
  let seq = 0
  /** 从 SSE 文本抽 data: 帧并解析 JSON,返回首个带匹配 id 的消息 */
  function parseSse(text: string, id: number): { result?: unknown; error?: { message?: string } } | null {
    for (const block of text.split('\n\n')) {
      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload) continue
        try {
          const msg = JSON.parse(payload) as { id?: number; result?: unknown; error?: { message?: string } }
          if (msg.id === id) return msg
        } catch {
          /* 非 JSON 帧跳过(注释/心跳) */
        }
      }
    }
    return null
  }

  return {
    async request(method, params) {
      const id = ++seq
      const resp = await doFetch(opts.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(opts.headers ?? {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) }),
      })
      const text = await resp.text()
      if (!resp.ok) throw new Error(`MCP HTTP ${resp.status}:${text.slice(0, 300)}`)
      const contentType = resp.headers.get('content-type') ?? ''
      let msg: { result?: unknown; error?: { message?: string } } | null = null
      if (contentType.includes('event-stream')) {
        msg = parseSse(text, id)
      } else {
        msg = JSON.parse(text) as { result?: unknown; error?: { message?: string } }
      }
      if (!msg) throw new Error('MCP HTTP 响应未含匹配 id 的消息')
      if (msg.error) throw new Error(msg.error.message ?? 'MCP 错误')
      return msg.result
    },
    notify() {},
    close() {},
  }
}

// ---------------------------------------------------------------------------
// ③ 工具适配：MCP 工具 → pi-kernel 工具面（prefix 防命名冲突）
// ---------------------------------------------------------------------------

export function toKernelTools(client: McpClient, tools: McpTool[], opts?: { prefix?: string }): ToolDefinition[] {
  const prefix = opts?.prefix ?? 'mcp_'
  return tools.map((tool) => ({
    name: `${prefix}${tool.name}`,
    description: tool.description ?? `MCP 工具 ${tool.name}`,
    execute: async (params: Record<string, unknown>) => {
      const result = await client.callTool(tool.name, params)
      return { text: mcpResultText(result) }
    },
  }))
}

// ---------------------------------------------------------------------------
// ② 工具发现：注册多 MCP server，按需求描述匹配端点（对标 Monid「describe → find endpoint」）
// ---------------------------------------------------------------------------

export interface McpServerEntry {
  server: string
  client: McpClient
  tools: McpTool[]
}

export class McpToolRegistry {
  private readonly servers = new Map<string, McpServerEntry>()

  async addServer(name: string, client: McpClient): Promise<void> {
    const tools = await client.listTools()
    this.servers.set(name, { server: name, client, tools })
  }

  list(): Array<{ server: string; tool: McpTool }> {
    return [...this.servers.values()].flatMap((s) => s.tools.map((tool) => ({ server: s.server, tool })))
  }

  /** 按需求描述发现端点：名称/描述匹配打分，降序返回 */
  discover(query: string): Array<{ server: string; tool: McpTool; score: number }> {
    const q = query.toLowerCase()
    return this.list()
      .map((e) => ({ ...e, score: scoreMatch(q, e.tool) }))
      .filter((e) => e.score > 0)
      .sort((a, b) => b.score - a.score)
  }

  async call(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    for (const s of this.servers.values()) {
      if (s.tools.some((t) => t.name === name)) return s.client.callTool(name, args)
    }
    throw new Error(`工具未注册:${name}`)
  }

  size(): number {
    return this.servers.size
  }
}

function scoreMatch(q: string, tool: McpTool): number {
  const name = tool.name.toLowerCase()
  const desc = (tool.description ?? '').toLowerCase()
  if (name === q) return 100
  if (name.includes(q) || desc.includes(q)) return 50
  const words = q.split(/\s+/).filter(Boolean)
  const hits = words.filter((w) => name.includes(w) || desc.includes(w)).length
  return hits > 0 ? hits * 10 : 0
}
