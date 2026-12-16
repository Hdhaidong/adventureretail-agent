// test/selftest-mcp-native.ts — MCP 工具层 durable native 自测（registry + list/discover/call 服务面）
import assert from 'node:assert/strict'
import { McpClient, McpToolRegistry, createInMemoryMcpTransport, mcpResultText } from '../kernel/core/mcp-client.ts'
import { createNativeMcp } from '../durable/mcp-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const client = new McpClient(
    createInMemoryMcpTransport({
      tools: [
        { name: 'amazon_price', description: '查亚马逊商品价格' },
        { name: 'company_enrich', description: '公司信息 enrichment' },
      ],
      call: async (name, args) => {
        if (name === 'amazon_price') return { asin: args.asin, price: 19.99 }
        if (name === 'company_enrich') return { name: 'Acme', employees: 500 }
        throw new Error(`unknown:${name}`)
      },
    }),
  )
  const registry = new McpToolRegistry()
  await registry.addServer('fake', client)

  const mcp = createNativeMcp(registry)

  // 1. list
  ok(mcp.list().length === 2, 'list 应返回 2 个工具')

  // 2. discover（describe → find）
  const found = mcp.discover('amazon price')
  ok(found.length === 1 && found[0]!.tool.name === 'amazon_price', 'discover 应命中 amazon_price')

  // 3. call
  const r1 = await mcp.call('amazon_price', { asin: 'B0ABC' })
  ok(mcpResultText(r1).includes('19.99'), 'call amazon_price 应返回价格')
  const r2 = await mcp.call('company_enrich', {})
  ok(mcpResultText(r2).includes('Acme'), 'call company_enrich 应返回公司')

  console.log(`selftest-mcp-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
