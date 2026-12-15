// test/selftest-base-api.ts — 底座 API 面自测（/api/persona、/api/knowledge）
// 运行：npx jiti test/selftest-base-api.ts
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'pi-kernel-base-api-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

function httpJson(port: number, method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers: payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {},
      },
      (res) => {
        let data = ''
        res.on('data', (chunk: Buffer) => (data += chunk))
        res.on('end', () => {
          let json: any = null
          try { json = JSON.parse(data) } catch { json = data }
          resolve({ status: res.statusCode ?? 0, json })
        })
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

async function main(): Promise<void> {
  const { createCliApp } = await import('../cli/cli-app.ts')
  const app = await createCliApp({
    stateDir: join(root, 'app'),
    consolePort: 0,
    knowledge: { dirs: [join(process.cwd(), 'knowledge')] },
  })
  const port = app.console.port

  // ---- Persona API ----
  const persona = await httpJson(port, 'GET', '/api/persona')
  ok(persona.status === 200 && persona.json.enabled === true, 'GET /api/persona 应启用')
  ok(persona.json.active === 'default', '默认 persona 应为 default')
  ok(Array.isArray(persona.json.personas) && persona.json.personas.length >= 3, '应列出至少 3 个 persona')
  ok(persona.json.personas.some((p: { id: string; rules: string[] }) => p.id === 'ops' && p.rules.length > 0), 'persona 应带规则')

  const switched = await httpJson(port, 'PUT', '/api/persona', { id: 'ops' })
  ok(switched.status === 200 && switched.json?.persona?.id === 'ops', 'PUT 切换 ops 应成功')
  const after = await httpJson(port, 'GET', '/api/persona')
  ok(after.json.active === 'ops', '切换后 active 应为 ops')
  const bad = await httpJson(port, 'PUT', '/api/persona', { id: 'nope' })
  ok(bad.status === 400, '未知 persona 应 400')

  // ---- 知识包 API ----
  const packs = await httpJson(port, 'GET', '/api/knowledge')
  ok(packs.status === 200 && packs.json.enabled === true, 'GET /api/knowledge 应启用')
  ok(packs.json.packs.some((p: { id: string }) => p.id === 'mic-platform'), '应含 mic-platform 知识包')
  const hits = await httpJson(port, 'GET', '/api/knowledge?query=' + encodeURIComponent('询盘'))
  ok(hits.status === 200 && Array.isArray(hits.json.hits) && hits.json.hits.length > 0, '检索应命中')
  const entry = await httpJson(port, 'GET', '/api/knowledge/mic-platform/overview')
  ok(entry.status === 200 && entry.json?.entry?.content.length > 0, '读取知识条目应返回全文')
  const missing = await httpJson(port, 'GET', '/api/knowledge/mic-platform/nope')
  ok(missing.status === 404, '未知条目应 404')

  await app.close()
  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-base-api: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
