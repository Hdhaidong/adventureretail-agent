// durable/mcp-native.ts — MCP 工具层(官方 pi-durable 原语版,SAW v2 迁移)。
// 纯内存模块(客户端/注册表),无 defineDoc;只把工具面包成 defineExtension + 工具。
// McpClient/McpToolRegistry 复用旧 kernel/core/mcp-client.ts(协议逻辑无需迁移),本模块即 durable 装配面。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import { McpClient, McpToolRegistry, createInMemoryMcpTransport, createStdioMcpTransport, mcpResultText, toKernelTools, type McpCallResult, type McpTool } from '../kernel/core/mcp-client.ts'

export interface NativeMcpService {
  readonly extension: Extension
  registry: McpToolRegistry
  list(): Array<{ server: string; tool: McpTool }>
  discover(query: string): Array<{ server: string; tool: McpTool; score: number }>
  call(name: string, args: Record<string, unknown>): Promise<McpCallResult>
}

export function createNativeMcp(registry: McpToolRegistry): NativeMcpService {
  const listTool = defineTool({
    name: 'mcp_list',
    description: '列出所有已连接 MCP server 的工具',
    parameters: Type.Object({}),
    async execute() {
      const tools = registry.list()
      const text = tools.length ? tools.map((t) => `- ${t.server}/${t.tool.name}: ${t.tool.description ?? ''}`).join('\n') : '(无 MCP 工具)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const discoverTool = defineTool({
    name: 'mcp_discover',
    description: '按需求描述发现 MCP 工具(describe → find endpoint)',
    parameters: Type.Object({ query: Type.String() }),
    async execute(args) {
      const found = registry.discover(args.query)
      const text = found.length ? found.map((f) => `- ${f.server}/${f.tool.name} (${f.score}): ${f.tool.description ?? ''}`).join('\n') : '(未找到匹配工具)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const callTool = defineTool({
    name: 'mcp_call',
    description: '调用一个 MCP 工具(按名称)',
    parameters: Type.Object({ name: Type.String(), arguments: Type.Optional(Type.Record(Type.String(), Type.Any())) }),
    async execute(args) {
      const result = await registry.call(args.name, (args.arguments ?? {}) as Record<string, unknown>)
      return { output: [{ type: 'text', text: mcpResultText(result) }] }
    },
  })

  const extension = defineExtension({ name: 'mcp', tools: [listTool, discoverTool, callTool] })

  return {
    extension,
    registry,
    list: () => registry.list(),
    discover: (query) => registry.discover(query),
    call: (name, args) => registry.call(name, args),
  }
}

export { McpToolRegistry, McpClient, mcpResultText, createInMemoryMcpTransport, createStdioMcpTransport, toKernelTools }
export type { McpCallResult, McpTool }
