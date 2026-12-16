// 临时冒烟:三链路一次性验证 —— ① web service(/api/skills 端点群 + persona/webhooks)
// ② web search(/api/knowledge?query=) ③ websocket/SSE(/events 流)
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createCliApp } from '../cli/cli-app.ts'

const stateDir = join('.pi-kernel-state', 'tmp-skills-smoke')
rmSync(stateDir, { recursive: true, force: true })

// 知识包种子(search 链路用)
const packDir = join(stateDir, 'packs', 'demo-pack')
mkdirSync(packDir, { recursive: true })
writeFileSync(join(packDir, 'overview.md'), 'AdventureRetail 是无业务纯 Agent 底座，面板继承星轨。', 'utf8')
writeFileSync(join(packDir, 'skills.md'), 'skill 三件套：create-skill / install-ability / publish-ability。', 'utf8')
writeFileSync(
  join(packDir, 'pack.json'),
  JSON.stringify({
    id: 'demo-pack',
    name: '冒烟知识包',
    version: '1.0.0',
    entries: [
      { id: 'overview', title: '平台概览', tags: ['底座'], file: 'overview.md' },
      { id: 'skills', title: '技能三件套', tags: ['skill'], file: 'skills.md' },
    ],
  }, null, 2),
  'utf8',
)

const app = await createCliApp({ stateDir, consolePort: 0, knowledge: { dirs: [packDir] } })
const base = `http://127.0.0.1:${app.consolePort}`
let failed = 0

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(base + path, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
  })
  const json = await res.json().catch(() => null)
  return { status: res.status, json }
}

function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed++
}

// ── ① web service:/api/skills 端点群 ──────────────────────────────
let r = await call('GET', '/api/skills')
check('GET /api/skills 装配', r.status === 200 && r.json.enabled === true && Array.isArray(r.json.skills))

r = await call('POST', '/api/skills/create', { name: 'demo-search-agent', description: '冒烟演示能力', type: 'skill' })
check('POST /api/skills/create', r.status === 200 && r.json.ok === true && r.json.skill?.name === 'demo-search-agent')

r = await call('POST', '/api/skills/create', { name: 'demo-search-agent' })
check('create 重名 400', r.status === 400, r.json?.error ?? '')

r = await call('PUT', '/api/skills/demo-search-agent', { enabled: false })
check('PUT /api/skills/:name 停用', r.status === 200 && r.json.skill?.enabled === false)

r = await call('PUT', '/api/skills/unknown-skill', { enabled: true })
check('PUT 未知 skill 404', r.status === 404)

r = await call('POST', '/api/skills/publish', { name: 'demo-search-agent' })
check('POST /api/skills/publish', r.status === 200 && typeof r.json.skill?.publishedAt === 'string')

r = await call('GET', '/api/skills')
check('GET 清单含新能力', r.json.skills.some((s: any) => s.name === 'demo-search-agent' && s.enabled === false))

// install 链路:临时 manifest
const installDir = join(stateDir, 'install-src')
mkdirSync(installDir, { recursive: true })
writeFileSync(join(installDir, 'skill.json'), JSON.stringify({ name: 'imported-skill', version: '2.0.0', description: '外部导入' }), 'utf8')
r = await call('POST', '/api/skills/install', { source: installDir })
check('POST /api/skills/install', r.status === 200 && r.json.skill?.name === 'imported-skill' && r.json.skill?.version === '2.0.0')

// persona / webhooks 服务链路
r = await call('GET', '/api/persona')
check('GET /api/persona', r.status === 200 && r.json.enabled === true && Array.isArray(r.json.personas) && r.json.personas.length >= 3)

r = await call('PUT', '/api/persona', { id: 'analyst' })
check('PUT /api/persona 切换', r.status === 200 && r.json.persona?.id === 'analyst')

r = await call('GET', '/api/webhooks')
check('GET /api/webhooks', r.status === 200 && r.json.enabled === true && Array.isArray(r.json.subscriptions))

r = await call('POST', '/api/webhooks', { url: 'https://example.com/hook', topics: ['notification.inapp'] })
check('POST /api/webhooks 订阅', r.status === 201 && r.json.subscription?.url === 'https://example.com/hook')

// ── ② web search:/api/knowledge?query= ────────────────────────────
r = await call('GET', '/api/knowledge')
check('GET /api/knowledge 包清单', r.status === 200 && r.json.packs?.length === 1 && r.json.packs[0].id === 'demo-pack')

r = await call('GET', '/api/knowledge?query=' + encodeURIComponent('三件套'))
check(
  'GET /api/knowledge?query= 检索命中',
  r.status === 200 && Array.isArray(r.json.hits) && r.json.hits.length >= 1 && r.json.hits[0].id === 'skills',
  `hits=${r.json?.hits?.length ?? 0}`,
)

// ── ③ websocket/SSE:/events 流 ───────────────────────────────────
const sse = await fetch(base + '/events')
const contentType = sse.headers.get('content-type') ?? ''
check('GET /events 是 event-stream', sse.ok && contentType.includes('text/event-stream'), contentType)
// 读首个数据块即断开(SSE 常开;验证到流式响应即可)
const reader = sse.body!.getReader()
const { value } = await reader.read()
const firstChunk = new TextDecoder().decode(value ?? new Uint8Array())
check('SSE 首块可读', firstChunk.length > 0, firstChunk.slice(0, 60).replace(/\n/g, '⏎'))
await reader.cancel()

await app.close()
rmSync(stateDir, { recursive: true, force: true })
console.log(failed === 0 ? '\nALL PASS（三链路：web service / web search / SSE 事件流）' : `\n${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
