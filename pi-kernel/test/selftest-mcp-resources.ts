// test/selftest-mcp-resources.ts — MCP resources/prompts 面自测(对齐 Claude Desktop MCP 语义基准;in-memory 离线)
import assert from 'node:assert/strict'
import { McpClient, McpToolRegistry, createInMemoryMcpTransport } from '../kernel/core/mcp-client.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // ① 全能力 server:tools + resources + prompts
  const client = new McpClient(
    createInMemoryMcpTransport({
      tools: [{ name: 'demo', description: 'demo 工具' }],
      call: async () => 'ok',
      resources: [{ uri: 'mem://notes/1', name: 'notes-1', description: '笔记', mimeType: 'text/markdown' }],
      readResource: async (uri) => ({ contents: [{ uri, text: `内容:${uri}`, mimeType: 'text/markdown' }] }),
      prompts: [{ name: 'summarize', description: '摘要模板', arguments: [{ name: 'topic', required: true }] }],
      getPrompt: async (name, args) => ({
        description: `模板 ${name}`,
        messages: [{ role: 'user', content: { type: 'text', text: `请摘要:${args?.topic ?? '(无主题)'}` } }],
      }),
    }),
  )
  await client.initialize()

  const resources = await client.listResources()
  ok(resources.length === 1 && resources[0]!.uri === 'mem://notes/1', 'resources/list 应列出')

  const contents = await client.readResource('mem://notes/1')
  ok(contents.contents.length === 1 && contents.contents[0]!.text === '内容:mem://notes/1', 'resources/read 应返回内容')

  const prompts = await client.listPrompts()
  ok(prompts.length === 1 && prompts[0]!.name === 'summarize', 'prompts/list 应列出')

  const prompt = await client.getPrompt('summarize', { topic: 'MCP 对齐' })
  ok(prompt.messages.length === 1 && (prompt.messages[0]!.content.text ?? '').includes('MCP 对齐'), 'prompts/get 应渲染参数')

  // ② 经注册表的 server 同样具备(注册表聚合的 server 与直连同一 client 契约)
  const registry = new McpToolRegistry()
  const client2 = new McpClient(
    createInMemoryMcpTransport({
      tools: [{ name: 't2', description: 't2' }],
      call: async () => 'ok',
      resources: [{ uri: 'file:///a', name: 'a' }],
      readResource: async (uri) => ({ contents: [{ uri, text: 'A' }] }),
      prompts: [{ name: 'p2' }],
      getPrompt: async (name) => ({ messages: [{ role: 'user', content: { type: 'text', text: name } }] }),
    }),
  )
  await registry.addServer('srv2', client2)
  ok(registry.list().some((t) => t.server === 'srv2' && t.tool.name === 't2'), '注册表工具面不受影响')

  // ③ 无 resources 能力的 server:诚实报错(不伪装空列表)
  const bare = new McpClient(createInMemoryMcpTransport({ tools: [{ name: 't' }], call: async () => 'ok' }))
  await assert.rejects(() => bare.listResources(), /未实现 resources/, '无能力 server 应诚实报错')
  await assert.rejects(() => bare.listPrompts(), /未实现 prompts/, '无能力 server 应诚实报错')

  console.log(`selftest-mcp-resources: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
