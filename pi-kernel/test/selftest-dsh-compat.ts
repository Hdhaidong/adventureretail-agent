// test/selftest-dsh-compat.ts — DSH 插件运行时自测（ctx 桥接:工具注册/提示词段/write 名单/effect 清理/未知 inject 如实）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadDshPlugin } from '../durable/dsh-compat.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-compat-'))
  // 一个 DSH 形状插件(.mjs):2 工具(1读1写) + 1 提示词段 + 1 effect + 1 未知 inject
  const plugin = `
export const name = 'test-dsh-plugin'
export const inject = ['tools', 'systemPrompt', 'webServer', 'session']
export function apply(ctx, config) {
  ctx.tools.register({
    name: 'price_lookup',
    description: '查价格',
    parameters: { asin: { type: 'string', required: true } },
    execute: (args) => ({ text: 'price:' + String(args.asin) }),
    write: false,
  })
  ctx.tools.register({
    name: 'price_update',
    description: '改价格',
    parameters: { asin: { type: 'string', required: true }, price: { type: 'number', required: true } },
    execute: (args) => ({ text: 'updated:' + String(args.price) }),
    write: true,
  })
  ctx.systemPrompt.section({ name: 'test-section', text: '你是测试插件。' })
  ctx.effect(() => () => { globalThis.__compatDisposed = true })
}
`
  const pluginPath = join(dir, 'test-plugin.mjs')
  writeFileSync(pluginPath, plugin, 'utf8')

  const result = await loadDshPlugin(pluginPath, { dataDir: dir })
  ok(result.name === 'test-dsh-plugin', '插件名应来自模块导出')
  ok(result.writeTools.join(',') === 'price_update', 'write:true 工具应进 writeTools 名单')
  ok(result.sections.length === 1 && result.sections[0]!.text.includes('测试插件'), '提示词段应被桥接')
  ok(result.unsupported.some((u) => u.includes('session')), '未知 inject 应如实列入 unsupported')

  // 工具可执行(从 extension 取 price_lookup)
  const tools = (result.extension as unknown as { tools: Array<{ name: string; execute: (a: Record<string, unknown>) => Promise<{ output: Array<{ text: string }> }> }> }).tools ?? []
  const lookup = tools.find((t) => t.name === 'price_lookup')
  ok(Boolean(lookup), '桥接后应有 price_lookup 工具')
  const out = await lookup!.execute({ asin: 'B0TEST' })
  ok(String(out.output[0]!.text).includes('price:B0TEST'), '桥接工具应可执行并回包')

  // dispose 链
  result.dispose()
  ok((globalThis as { __compatDisposed?: boolean }).__compatDisposed === true, 'effect 清理链应被调用')

  // 缺 apply 的文件:如实报错
  const bad = join(dir, 'bad.mjs')
  writeFileSync(bad, 'export const name = "bad"', 'utf8')
  await loadDshPlugin(bad).then(
    () => ok(false, '缺 apply 应拒绝'),
    (e: Error) => ok(e.message.includes('apply'), '缺 apply 应拒绝'),
  )

  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-dsh-compat: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
