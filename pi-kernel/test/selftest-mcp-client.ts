// test/selftest-mcp-client.ts — 自研 MCP 客户端自测（initialize / listTools / callTool / 结果压平 / 未知工具报错）
import assert from 'node:assert/strict'
import { McpClient, McpToolRegistry, createInMemoryMcpTransport, mcpResultText, toKernelTools } from '../kernel/core/mcp-client.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const server = {
    tools: [
      { name: 'amazon_price', description: '查亚马逊商品价格', inputSchema: { type: 'object', properties: { asin: { type: 'string' } } } },
      { name: 'company_enrich', description: '公司信息 enrichment' },
    ],
    call: async (name: string, args: Record<string, unknown>) => {
      if (name === 'amazon_price') return { asin: args.asin, price: 19.99, currency: 'USD' }
      if (name === 'company_enrich') return { name: 'Acme', employees: 500 }
      throw new Error(`unknown:${name}`)
    },
  }
  const client = new McpClient(createInMemoryMcpTransport(server))

  // 1. initialize
  const init = await client.initialize()
  ok(init.protocolVersion === '2024-11-05', 'initialize 应返回协议版本')

  // 2. listTools
  const tools = await client.listTools()
  ok(tools.length === 2 && tools[0].name === 'amazon_price', 'listTools 应返回工具清单')

  // 3. callTool + 结果压平
  const r1 = await client.callTool('amazon_price', { asin: 'B0ABC' })
  ok(mcpResultText(r1).includes('19.99'), 'callTool amazon_price 应返回价格')
  const r2 = await client.callTool('company_enrich', {})
  ok(mcpResultText(r2).includes('Acme'), 'callTool company_enrich 应返回公司')

  // 4. 未知工具报错
  await client.callTool('nope', {}).then(
    () => ok(false, '未知工具应报错'),
    (e: Error) => ok(e.message.includes('unknown'), '未知工具应报错'),
  )

  // 5. toKernelTools 适配器：MCP 工具 → pi-kernel 工具面
  const kernelTools = toKernelTools(client, tools)
  ok(kernelTools.length === 2 && kernelTools[0].name === 'mcp_amazon_price', 'toKernelTools 应加 mcp_ 前缀')
  const execResult = (await kernelTools[0]!.execute({ asin: 'B0XYZ' }, {} as never)) as { text?: string }
  ok(String(execResult.text ?? '').includes('19.99'), '适配后的工具 execute 应经 MCP 返回结果')

  // 6. McpToolRegistry 工具发现（describe → find endpoint）
  const registry = new McpToolRegistry()
  await registry.addServer('monid', client)
  ok(registry.size() === 1, 'registry 应注册 1 个 server')
  const byPrice = registry.discover('amazon price')
  ok(byPrice.length === 1 && byPrice[0]!.tool.name === 'amazon_price', 'discover("amazon price") 应命中 amazon_price')
  const byCompany = registry.discover('company')
  ok(byCompany[0]?.tool.name === 'company_enrich', 'discover("company") 应命中 company_enrich')
  const r3 = await registry.call('company_enrich', {})
  ok(mcpResultText(r3).includes('Acme'), 'registry.call 应经 MCP 返回结果')

  console.log(`selftest-mcp-client: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
