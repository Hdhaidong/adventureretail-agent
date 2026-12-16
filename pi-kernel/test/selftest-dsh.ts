// test/selftest-dsh.ts — DSH 路线适配自测（23 工具 / 审批闸门 / 业务清单+连接 / 面板 HTTP）
// 运行：npx jiti test/selftest-dsh.ts
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-ignore 原生 ESM 适配器（DSH Cordis 插件）
import { apply, name, inject } from '../dsh-plugin/index.mjs'

const stateDir = mkdtempSync(join(tmpdir(), 'pi-kernel-dsh-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

function fetchBody(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port, path }, (res) => {
      let data = ''
      res.on('data', (chunk) => (data += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }))
    }).on('error', reject)
  })
}

function postBody(port: number, path: string, body: unknown, method = 'POST'): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body)
    const req = request(
      { host: '127.0.0.1', port, path, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } },
      (res) => {
        let data = ''
        res.on('data', (chunk) => (data += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data }))
      },
    )
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

function mockHost() {
  const routes: Array<{ path: string; handler: (req: unknown, res: unknown) => void }> = []
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname
    const hit = [...routes].reverse().find((route) => path === route.path || path.startsWith(`${route.path}/`))
    if (hit) return hit.handler(req, res)
    res.writeHead(404)
    res.end()
  })
  return {
    server,
    webServer: {
      register(route: { path: string; handler: (req: unknown, res: unknown) => void }) {
        routes.push(route)
        return () => routes.splice(routes.indexOf(route), 1)
      },
    },
  }
}

function mockCtx(webServer: unknown) {
  const tools = new Map<string, { name: string; parameters: unknown; execute: (args?: Record<string, unknown>) => Promise<{ text: string; details?: unknown }> }>()
  const listeners: Array<{ event: string; handler: (exec: { name: string; args?: Record<string, unknown> }, next: () => unknown) => Promise<unknown> }> = []
  const prompts: Array<{ name: string; text: string }> = []
  const effects: Array<() => void> = []
  return {
    tools: { register: (tool: unknown) => tools.set((tool as { name: string }).name, tool as never) },
    on: (event: string, handler: never) => listeners.push({ event, handler }),
    systemPrompt: { section: (entry: { name: string; text: string }) => prompts.push(entry) },
    logger: () => {},
    effect: (fn: () => () => void) => effects.push(fn()),
    inject: (_deps: string[], callback: (ctx: unknown) => void) => {
      callback({ webServer, logger: () => {}, effect: (fn: () => () => void) => effects.push(fn()) })
    },
    _tools: tools,
    _listeners: listeners,
    _prompts: prompts,
    _effects: effects,
  }
}

async function main(): Promise<void> {
  const host = mockHost()
  const ctx = mockCtx(host.webServer)
  const runtime = apply(ctx as never, { dataDir: stateDir, webBase: '/mic-dsh' }) as {
    store: { persist(): void; listProducts(): Array<{ id: string; model: string }> }
    ops: { listBusinesses(): unknown[]; listConnections(): unknown[] }
  }
  ok(name === 'mic-dsh', '插件名应为 mic-dsh')
  ok(inject.includes('tools') && inject.includes('systemPrompt'), '应注入 tools/systemPrompt')
  ok(ctx._tools.size === 23, `应注册 23 个工具（19 领域 + 4 运营），实际 ${ctx._tools.size}`)
  ok(ctx._prompts.length === 1 && ctx._prompts[0]!.text.includes('中国制造网'), '应注入系统提示词')

  const gate = ctx._listeners.find((entry) => entry.event === 'tools/pre-execute')!.handler
  const asked = await gate({ name: 'mic_product_create', args: { model: 'X-1', title: '测试' } }, () => ({ kind: 'allow' }))
  ok((asked as { kind?: string }).kind === 'ask', '领域写工具应触发审批 ask')
  const askedOps = await gate({ name: 'connection_upsert', args: { name: 'WhatsApp' } }, () => ({ kind: 'allow' }))
  ok((askedOps as { kind?: string }).kind === 'ask', '运营写工具应触发审批 ask')
  const passedRead = await gate({ name: 'mic_product_list', args: {} }, () => ({ kind: 'allow' }))
  ok((passedRead as { kind?: string }).kind === 'allow', '读工具应放行')

  const listTool = ctx._tools.get('mic_product_list')!
  const empty = await listTool.execute({})
  ok(empty.text.includes('共 0 个产品'), '空库应返回 0 个产品')

  const create = ctx._tools.get('mic_product_create')!
  const created = await create.execute({ model: 'X-1', title: '测试产品', category: '工程机械', price: 100, cost: 80 })
  ok(created.text.includes('已创建产品'), '应能创建产品')
  const productId = runtime.store.listProducts()[0]!.id
  const priceTool = ctx._tools.get('mic_product_price_change')!
  await assert.rejects(() => priceTool.execute({ productId, newPrice: 70 }), /20% 红线/, '深折应拒绝')
  const deep = await priceTool.execute({ productId, newPrice: 70, confirmDeepDiscount: true })
  ok(deep.text.includes('70'), '确认深折后应生效')

  // 业务清单 + 连接（自动登记）
  ok(runtime.ops.listBusinesses().length === 0, '业务清单默认留空（不自动登记）')
  ok(runtime.ops.listConnections().length === 0, '连接默认留空（非业务化）')
  const bizTool = ctx._tools.get('business_list')!
  const biz = await bizTool.execute({})
  ok(biz.text.includes('暂无业务线'), 'business_list 空清单应诚实降级')

  // 面板 HTTP
  const port = await new Promise<number>((resolve) => host.server.listen(0, '127.0.0.1', () => resolve((host.server.address() as { port: number }).port)))
  const html = await fetchBody(port, '/mic-dsh')
  ok(html.status === 200 && html.body.includes('业务清单') && html.body.includes('连接'), '面板应含业务清单/连接')
  const overview = await fetchBody(port, '/mic-dsh/api/overview')
  const overviewJson = JSON.parse(overview.body) as { counts: { businesses: number; connections: number }; mic: { products: number } }
  ok(overviewJson.counts.businesses === 0, 'overview 业务线应为 0')
  ok(overviewJson.counts.connections === 0, 'overview 连接应为 0')
  ok(overviewJson.mic.products === 1, 'overview 应含 MIC 产品数')
  const missing = await fetchBody(port, '/mic-dsh/api/nope')
  ok(missing.status === 404, '未知 API 应 404')

  // 通用 Agent 面板（继承 PI 底座）
  const agentHtml = await fetchBody(port, '/agent-dsh/')
  ok(agentHtml.status === 200 && agentHtml.body.includes('知识包'), '通用面板应托管 PI 面板')
  const agentJs = await fetchBody(port, '/agent-dsh/pi-web.js')
  ok(agentJs.status === 200 && agentJs.body.includes('function'), '通用面板静态资源可访问')
  const agentOverview = await fetchBody(port, '/agent-dsh/api/overview')
  ok(JSON.parse(agentOverview.body).brand.includes('DSH'), '通用 overview 应标注 DSH')
  const knowledge = await fetchBody(port, '/agent-dsh/api/knowledge')
  const knowledgeJson = JSON.parse(knowledge.body) as { enabled: boolean; packs: unknown[] }
  ok(knowledgeJson.enabled === true && Array.isArray(knowledgeJson.packs), '知识包 API 应启用')
  const persona = await fetchBody(port, '/agent-dsh/api/persona')
  ok(JSON.parse(persona.body).active === 'default', 'Persona 默认 default')
  const switched = await postBody(port, '/agent-dsh/api/persona', { id: 'ops' }, 'PUT')
  ok(switched.status === 200 && JSON.parse(switched.body).persona.id === 'ops', 'Persona 可切换')
  const notifications = await fetchBody(port, '/agent-dsh/api/notifications')
  const notifJson = JSON.parse(notifications.body) as { enabled: boolean; counts: { unread: number } }
  ok(notifJson.enabled === true && notifJson.counts.unread === 0, '通知默认空')
  const pushed = await postBody(port, '/agent-dsh/api/notifications', { title: '测试通知', level: 'warn' })
  ok(pushed.status === 201, '宿主可推通知')
  const afterPush = JSON.parse((await fetchBody(port, '/agent-dsh/api/notifications')).body) as { counts: { unread: number } }
  ok(afterPush.counts.unread === 1, '通知未读应为 1')
  const webhooks = await fetchBody(port, '/agent-dsh/api/webhooks')
  ok(JSON.parse(webhooks.body).enabled === true, 'Webhook API 应启用')

  // 任务 / 审批 / 网关（对齐 PI 面板）
  const tasksEmpty = JSON.parse((await fetchBody(port, '/agent-dsh/api/tasks')).body) as { queue: unknown[] }
  ok(Array.isArray(tasksEmpty.queue) && tasksEmpty.queue.length === 0, '任务默认空')
  const taskCreated = await postBody(port, '/agent-dsh/api/tasks', { title: '测试任务', instructions: '来自面板' })
  ok(taskCreated.status === 201 && JSON.parse(taskCreated.body).task.title === '测试任务', '宿主可建任务')
  const tasksAfter = JSON.parse((await fetchBody(port, '/agent-dsh/api/tasks')).body) as { queue: Array<{ title: string }> }
  ok(tasksAfter.queue.length === 1 && tasksAfter.queue[0]!.title === '测试任务', '任务列表可读')
  const drafts = JSON.parse((await fetchBody(port, '/agent-dsh/api/drafts')).body) as { enabled: boolean; drafts: unknown[] }
  ok(drafts.enabled === true && Array.isArray(drafts.drafts), '审批列表应启用')
  const channels = JSON.parse((await fetchBody(port, '/agent-dsh/api/channels')).body) as { channels: unknown[] }
  ok(channels.channels.length === 3, '网关应有 3 个渠道')
  const sent = await postBody(port, '/agent-dsh/api/channels/feishu/message', { text: '来自面板的消息' })
  ok(sent.status === 201, '宿主可发消息')
  const history = JSON.parse((await fetchBody(port, '/agent-dsh/api/channels/feishu/history')).body) as { messages: Array<{ text: string }> }
  ok(history.messages.length === 1 && history.messages[0]!.text.includes('来自面板'), '消息历史可读')

  // 关闭落盘
  for (const dispose of ctx._effects) dispose()
  await new Promise<void>((resolve) => host.server.close(() => resolve()))
  rmSync(stateDir, { recursive: true, force: true })
  console.log(`selftest-dsh: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
