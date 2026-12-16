// test/selftest-mcp-http.ts — MCP HTTP 传输自测（本地 http server:JSON 直读 + SSE 帧解析 + 完整 initialize/list/call 流）
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { McpClient, createHttpMcpTransport, mcpResultText } from '../kernel/core/mcp-client.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

/** 本地假 MCP server:POST JSON-RPC;stream=true 时以 SSE 帧回 */
function startFakeServer(): Promise<{ server: Server; port: number; calls: string[] }> {
  const calls: string[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const msg = JSON.parse(body) as { id: number; method: string; params?: { name?: string; arguments?: Record<string, unknown>; stream?: boolean } }
      calls.push(msg.method)
      const reply = (result: unknown): void => {
        const payload = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })
        const wantSse = msg.params?.stream === true || msg.method === 'tools/call'
        if (wantSse) {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          res.end(`: ping\n\ndata: ${payload}\n\n`)
        } else {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(payload)
        }
      }
      if (msg.method === 'initialize') {
        reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fake-http', version: '1.0.0' } })
      } else if (msg.method === 'tools/list') {
        reply({ tools: [{ name: 'amazon_price', description: '查价格' }] })
      } else if (msg.method === 'tools/call') {
        reply({ content: [{ type: 'text', text: `price:${String(msg.params?.arguments?.asin)}=19.99` }] })
      } else {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { message: `未知方法:${msg.method}` } }))
      }
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port
      resolve({ server, port, calls })
    })
  })
}

async function main(): Promise<void> {
  const { server, port, calls } = await startFakeServer()
  const url = `http://127.0.0.1:${port}/mcp`
  const client = new McpClient(createHttpMcpTransport({ url }))

  // 1. initialize(JSON 直读)
  const init = await client.initialize()
  ok(init.protocolVersion === '2024-11-05', 'initialize 应经 HTTP 返回协议版本')

  // 2. listTools(JSON)
  const tools = await client.listTools()
  ok(tools.length === 1 && tools[0]!.name === 'amazon_price', 'listTools 应经 HTTP 返回工具清单')

  // 3. callTool(SSE 帧解析路径)
  const r = await client.callTool('amazon_price', { asin: 'B0ABC' })
  ok(mcpResultText(r).includes('19.99'), 'callTool 应经 SSE 帧解析拿到结果')

  // 4. 方法序列
  ok(calls.join(',') === 'initialize,tools/list,tools/call', '方法序列应为 initialize→list→call')

  await client.close()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  console.log(`selftest-mcp-http: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
