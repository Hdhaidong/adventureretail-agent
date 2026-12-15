// test/selftest-experience-agent.ts — 自进化集成自测（v2.0.0：kernel-native 统一走 native experience 服务，跑完记 + 召回/进化 + 持久化）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNativeKernelApp } from '../durable/kernel-native.ts'
import { standardAgents } from '../host/standard-agents.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const stateDir = mkdtempSync(join(tmpdir(), 'exp-agent-'))
  let calls = 0

  const kernel = await createNativeKernelApp({
    stateDir,
    agents: [standardAgents[0]!],
    reactExecutor: async () => {
      calls++
      return { text: `调研结论(第${calls}次)`, model: 'fake', steps: 1 }
    },
  })

  // 1. 第一次跑：跑完自动记录经验(react 路径统一写 native experience 服务)
  const r1 = await kernel.agentReact!.run({ agentId: 'market-researcher', input: '调研美国小家电市场' })
  ok(r1.ok === true, '第一次跑通')
  ok((await kernel.experience.recall('美国小家电市场')).length === 1, '跑完应自动记录 1 条经验')

  // 2. 第二次跑：累计记录 + 召回可查
  await kernel.agentReact!.run({ agentId: 'market-researcher', input: '调研美国小家电市场' })
  ok((await kernel.experience.recall('美国小家电市场')).length === 2, '第二次跑完应累计 2 条')

  // 3. evolve：聚合成功教训
  const ev = await kernel.experience.evolve('美国小家电市场')
  ok(ev.matched >= 2, 'evolve 应聚合到 2 条')

  // 4. 持久化：重开回读（experience defineDoc 真相源）
  const kernel2 = await createNativeKernelApp({
    stateDir,
    agents: [standardAgents[0]!],
    reactExecutor: async () => ({ text: 'x', model: 'm', steps: 1 }),
  })
  ok((await kernel2.experience.recall('美国小家电')).length >= 2, '重开应回读经验(defineDoc)')
  await kernel2.close()

  await kernel.close()
  rmSync(stateDir, { recursive: true, force: true })
  console.log(`selftest-experience-agent: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
