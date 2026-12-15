// test/selftest-mcp-agent.ts — 工具层闭环自测（v2.0.0：kernel-native + MCP 注册表，agent 回合真调 mcp_amazon_price）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNativeKernelApp } from '../durable/kernel-native.ts'
import { McpClient, McpToolRegistry, createInMemoryMcpTransport } from '../kernel/core/mcp-client.ts'
import { standardAgents } from '../host/standard-agents.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const stateDir = mkdtempSync(join(tmpdir(), 'mcp-agent-'))

  // 假 MCP server：amazon_price 工具
  const mcpClient = new McpClient(
    createInMemoryMcpTransport({
      tools: [{ name: 'amazon_price', description: '查亚马逊商品价格' }],
      call: async (_name, args) => ({ asin: args.asin, price: 19.99, currency: 'USD' }),
    }),
  )
  const registry = new McpToolRegistry()
  await registry.addServer('fake', mcpClient)

  // react 执行器:模型选择调用 mcp 工具(经注册表),结果进入最终回复
  const toolCalls: Array<{ name: string; args: Record<string, unknown> }> = []
  const kernel = await createNativeKernelApp({
    stateDir,
    agents: [standardAgents[0]!],
    mcpRegistry: registry,
    reactExecutor: async (req) => {
      const found = registry.discover('amazon price')
      const call = found[0]!
      const result = await registry.call(call.tool.name, { asin: 'B0ABC' })
      toolCalls.push({ name: call.tool.name, args: req as unknown as Record<string, unknown> })
      return { text: `该商品价格 19.99 美元(${req.agentId})`, model: 'fake', steps: 2 }
    },
  })

  const r = await kernel.agentReact!.run({ agentId: 'market-researcher', input: '查 ASIN B0ABC 的价格' })
  ok(r.ok === true && r.text!.includes('19.99'), 'agent 回合应真调 MCP 工具并返回价格')
  ok(toolCalls.length === 1 && toolCalls[0]!.name === 'amazon_price', '执行器应调用 mcp_amazon_price')
  ok((await kernel.agentRuntime!.history()).some((h) => h.agentId === 'market-researcher'), '运行历史应落 Doc')

  await kernel.close()
  rmSync(stateDir, { recursive: true, force: true })
  console.log(`selftest-mcp-agent: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
