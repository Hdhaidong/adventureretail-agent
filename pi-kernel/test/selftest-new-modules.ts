// test/selftest-new-modules.ts — IM 适配器 / 插件注册表 / 数据库工作台
// 运行：npx jiti test/selftest-new-modules.ts
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  feishuSignature,
  verifyFeishu,
  normalizeFeishu,
  formatFeishu,
  wecomSignature,
  verifyWecom,
  normalizeWecom,
  formatWecom,
} from '../durable/im-adapters.ts'
import { createPluginRegistry } from '../durable/plugin-registry.ts'
import { assertReadOnlySql, createSqlAdapter, createRestAdapter, createDbWorkbench } from '../durable/db-workbench.ts'

const root = mkdtempSync(join(tmpdir(), 'pi-kernel-new-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // ---- IM 适配器 ----
  const body = JSON.stringify({ event: { message: { message_id: 'om_1', chat_id: 'oc_1', create_time: '1700000000000', content: JSON.stringify({ text: '你好' }) } } })
  const sig = feishuSignature('1700000000', 'n1', 'secret', body)
  ok(verifyFeishu({ timestamp: '1700000000', nonce: 'n1', secret: 'secret', body, signature: sig }), '飞书验签通过')
  ok(!verifyFeishu({ timestamp: '1700000000', nonce: 'n1', secret: 'secret', body, signature: 'bad' }), '飞书坏签名拒绝')
  const fm = normalizeFeishu(JSON.parse(body))
  ok(fm?.id === 'om_1' && fm?.text === '你好' && fm?.channel === 'feishu', '飞书入站归一')
  ok(fm?.at === new Date(1700000000000).toISOString(), '飞书时间解析')
  ok(formatFeishu('hi').content.text === 'hi', '飞书出站格式')
  ok(normalizeFeishu({}) === null, '空飞书事件返回 null')

  const wsig = wecomSignature('token', '1700000000', 'n2')
  ok(verifyWecom({ token: 'token', timestamp: '1700000000', nonce: 'n2', signature: wsig }), '企微验签通过')
  ok(!verifyWecom({ token: 'token', timestamp: '1700000000', nonce: 'n2', signature: 'bad' }), '企微坏签名拒绝')
  const xml = '<xml><MsgId><![CDATA[123]]></MsgId><FromUserName><![CDATA[user1]]></FromUserName><Content><![CDATA[ 询盘 ]]> </Content></xml>'
  const wm = normalizeWecom(xml)
  ok(wm?.id === '123' && wm?.text === '询盘' && wm?.peer === 'user1', '企微入站归一')
  ok(formatWecom('hi').includes('hi'), '企微出站格式')

  // ---- 插件注册表 ----
  const pluginRoot = join(root, 'plugins')
  const pluginDir = join(pluginRoot, 'demo')
  mkdirSync(pluginDir, { recursive: true })
  writeFileSync(join(pluginDir, 'plugin.json'), JSON.stringify({ id: 'demo', name: 'Demo', version: '1.0.0', entry: 'index.js', capabilities: ['tools'] }))
  writeFileSync(join(pluginDir, 'index.js'), 'export default {}')
  const registry = createPluginRegistry({ stateDir: join(root, 'state'), dirs: [pluginRoot] })
  ok(registry.list().length === 1, '启动扫描安装插件')
  ok(registry.get('demo')?.enabled === true, '默认启用')
  registry.enable('demo', false)
  ok(registry.get('demo')?.enabled === false, '可停用')
  const reloaded = createPluginRegistry({ stateDir: join(root, 'state') })
  ok(reloaded.get('demo')?.enabled === false, '启停状态回读')
  assert.throws(() => registry.install(pluginDir), /已安装/, '重复安装拒绝')
  ok(registry.remove('demo') === true, '可移除')
  ok(registry.list().length === 0, '移除后为空')
  const badDir = join(root, 'bad')
  mkdirSync(badDir, { recursive: true })
  writeFileSync(join(badDir, 'plugin.json'), JSON.stringify({ id: '../x', name: 'x', version: '1' }))
  assert.throws(() => registry.install(badDir), /非法插件 id/, '非法 id 拒绝')
  const toolNames = ((registry.extension as unknown as { tools?: Array<{ name: string }> }).tools ?? []).map((t) => t.name)
  ok(toolNames.includes('plugin_list'), '注册 plugin_list')

  // ---- 数据库工作台 ----
  ok(assertReadOnlySql('select * from t') === 'select * from t', 'SELECT 通过')
  ok(assertReadOnlySql('WITH x AS (select 1) select * from x').startsWith('WITH'), 'WITH 通过')
  assert.throws(() => assertReadOnlySql('update t set a=1'), /写关键字|只允许/, 'UPDATE 拒绝')
  assert.throws(() => assertReadOnlySql('select 1; delete from t'), /单条|写关键字/, '多语句拒绝')
  assert.throws(() => assertReadOnlySql('drop table t'), /只允许|写关键字/, 'DROP 拒绝')

  const sql = createSqlAdapter({ id: 'main', query: async (q) => [{ sql: q }] })
  ok((await sql.query({ sql: 'select 1' })).rows.length === 1, 'SQL 适配器查询')
  await assert.rejects(() => sql.query({ sql: 'delete from t' }), /写关键字|只允许/, 'SQL 适配器拦截写')

  const calls: string[] = []
  const rest = createRestAdapter({
    id: 'supabase',
    baseUrl: 'https://api.example.com',
    allowedPaths: ['/rest/v1/'],
    fetchImpl: (async (url: string) => {
      calls.push(url)
      return { ok: true, status: 200, text: async () => JSON.stringify([{ id: 1 }]) } as unknown as Response
    }) as unknown as typeof fetch,
  })
  const restRows = await rest.query({ path: '/rest/v1/orders', params: { select: '*' } })
  ok(restRows.rows.length === 1, 'REST 适配器查询')
  ok(calls[0].includes('select=%2A') || calls[0].includes('select=*'), 'REST 查询参数')
  await assert.rejects(() => rest.query({ path: '/admin/users' }), /白名单/, 'REST 白名单拦截')
  await assert.rejects(() => rest.query({ path: 'orders' }), /以 \/ 开头/, 'REST 必须 / 开头')
  await assert.rejects(() => rest.query({ path: '/rest/v1/../admin' }), /禁止 \.\./, 'REST 禁路径穿越')

  const wb = createDbWorkbench({ adapters: [sql, rest] })
  ok(wb.list().length === 2, '工作台列出适配器')
  ok((await wb.query('main', { sql: 'select 1' })).rows.length === 1, '工作台查询')
  assert.throws(() => wb.query('nope', { sql: 'select 1' }), /未知数据库适配器/, '未知适配器拒绝')
  const wbTools = ((wb.extension as unknown as { tools?: Array<{ name: string }> }).tools ?? []).map((t) => t.name)
  ok(wbTools.includes('db_query') && wbTools.includes('db_schema') && wbTools.includes('db_adapters'), '注册三个只读工具')

  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-new-modules: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
