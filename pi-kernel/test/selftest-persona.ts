// test/selftest-persona.ts — Persona 硬规则底座自测（内置/自定义/切换持久化/只读工具）
// 运行：npx jiti test/selftest-persona.ts
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPersonaRuntime, BUILTIN_PERSONAS } from '../durable/persona.ts'

const root = mkdtempSync(join(tmpdir(), 'pi-kernel-persona-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const stateDir = join(root, 'state')
  const customDir = join(root, 'custom')
  mkdirSync(customDir, { recursive: true })
  writeFileSync(
    join(customDir, 'persona.json'),
    JSON.stringify({ id: 'support', name: '客服', description: '客服口径', rules: ['先安抚再解决', '不承诺未确认事项'] }),
    'utf8',
  )

  const runtime = createPersonaRuntime({ stateDir, dirs: [customDir, join(root, 'missing')] })
  ok(BUILTIN_PERSONAS.length === 3, '内置 persona 应为 3 个')
  ok(runtime.list().length === 4, `应加载 4 个 persona（含自定义），实际 ${runtime.list().length}`)
  ok(runtime.active() === 'default', '默认激活 default')
  ok(runtime.get('support')?.rules.length === 2, '自定义 persona 规则应加载')

  const ops = runtime.select('ops')
  ok(ops.id === 'ops' && ops.rules.length >= 3, '切换到 ops 并带规则')
  ok(runtime.active() === 'ops', 'active() 应反映切换')
  assert.throws(() => runtime.select('nope'), /未知 persona/, '未知 persona 应拒绝')

  // 持久化：新实例回读
  const reloaded = createPersonaRuntime({ stateDir })
  ok(reloaded.active() === 'ops', '当前 persona 应持久化并回读')

  // 只读工具
  const tools = ((runtime.extension as unknown as { tools?: Array<{ name: string }> }).tools ?? []).map((t) => t.name)
  ok(tools.length === 1 && tools[0] === 'persona_list', '只暴露 persona_list 只读工具')

  const scope = runtime.scope()
  ok(scope.persona.id === 'ops' && scope.rules.length === scope.persona.rules.length, 'scope 返回当前规则')

  // 装配
  const { createCliApp } = await import('../cli/cli-app.ts')
  const app = await createCliApp({ stateDir: join(root, 'app'), consolePort: 0 })
  ok(app.persona !== undefined, 'persona 应默认装配')
  const names = app.registry.snapshot().tools().map((entry) => (entry.tool as { name?: string }).name ?? '')
  ok(names.includes('persona_list'), '应注册 persona_list')
  ok(app.persona!.active() === 'default', '新状态目录默认 default')
  await app.close()

  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-persona: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
