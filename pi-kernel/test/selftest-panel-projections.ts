// test/selftest-panel-projections.ts — 面板后端投影自测(v2.5):新能力四端点 + CRM 路由清账回归
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { get, request } from 'node:http'

const stateDir = mkdtempSync(join(tmpdir(), 'panel-projections-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

function httpJson(port: number, method: string, path: string): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method }, (res) => {
      let data = ''
      res.on('data', (chunk) => (data += chunk))
      res.on('end', () => {
        let json: any = null
        try {
          json = JSON.parse(data)
        } catch {
          json = data
        }
        resolve({ status: res.statusCode ?? 0, json })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

async function main(): Promise<void> {
  const { createCliApp } = await import('../cli/cli-app.ts')
  const app = await createCliApp({ stateDir, consolePort: 0 })
  const port = app.console.port
  try {
    // ① 凭据投影:启用 + 空清单(零密文)
    const cred = await httpJson(port, 'GET', '/api/credentials')
    ok(cred.status === 200 && cred.json.enabled === true && Array.isArray(cred.json.credentials), 'GET /api/credentials 应启用')
    // ② 文档投影:清单 + 未知 404
    const docs = await httpJson(port, 'GET', '/api/documents')
    ok(docs.status === 200 && docs.json.enabled === true && Array.isArray(docs.json.documents), 'GET /api/documents 应启用')
    const miss = await httpJson(port, 'GET', '/api/documents/nope')
    ok(miss.status === 404, '未知文档应 404')
    // ③ 产物投影:台账
    const arts = await httpJson(port, 'GET', '/api/artifacts')
    ok(arts.status === 200 && arts.json.enabled === true && Array.isArray(arts.json.artifacts), 'GET /api/artifacts 应启用')
    // ④ 真实渠道投影:三 provider 状态
    const ch = await httpJson(port, 'GET', '/api/channels-real')
    ok(ch.status === 200 && ch.json.enabled === true && (ch.json.channels as Array<{ channel: string }>).length === 3, 'channels-real 应返回三渠道状态')
    ok((ch.json.channels as Array<{ channel: string }>).some((c) => c.channel === 'slack'), '应含 slack 渠道')
    // ⑤ CRM 路由清账回归:不再 200 诚实降级,应 404
    const crm = await httpJson(port, 'GET', '/api/crm/stats')
    ok(crm.status === 404, `CRM 路由应已移除(实际 ${crm.status})`)
    // ⑥ 供应商发现投影:当前模型 + env 扫描
    const prov = await httpJson(port, 'GET', '/api/providers')
    ok(prov.status === 200 && prov.json.enabled === true && typeof prov.json.current?.modelId === 'string', 'GET /api/providers 应含当前模型')
    ok(Array.isArray(prov.json.discovered) && Array.isArray(prov.json.notConfigured), '发现/未配置应齐')
    // ⑦ 模型热切换投影:host/UI 写
    const httpPost = (port2: number, path: string, body: unknown): Promise<{ status: number; json: any }> =>
      new Promise((resolve, reject) => {
        const payload = JSON.stringify(body)
        const req = request({ host: '127.0.0.1', port: port2, path, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } }, (res) => {
          let data = ''
          res.on('data', (c) => (data += c))
          res.on('end', () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(data || '{}') }))
        })
        req.on('error', reject)
        req.write(payload)
        req.end()
      })
    const sw2 = await httpPost(port, '/api/model', { modelId: 'faux-2' })
    ok(sw2.status === 200 && sw2.json.current?.modelId === 'faux-2', 'POST /api/model 应切换并回显')
    const swBad = await httpPost(port, '/api/model', {})
    ok(swBad.status === 400, '缺 modelId 应 400')
  } finally {
    await app.close()
    rmSync(stateDir, { recursive: true, force: true })
  }
  console.log(`selftest-panel-projections: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
