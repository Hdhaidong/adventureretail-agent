// test/selftest-agent-react-native.ts — Agent ReAct durable 任务自测（run 成功路径 + 执行器错误折算 + 工具注册）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeAgentReact } from '../durable/agent-react-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // 1. 成功路径：executor 结果经官方任务返回
  const dir1 = mkdtempSync(join(tmpdir(), 'react-ok-'))
  const app1 = await createDurableApp({ stateDir: join(dir1, 'state') })
  const react1 = createNativeAgentReact(app1.harness, {
    executor: async (req) => ({ text: `回复:${req.input}`, model: 'fake', steps: 1 }),
  })
  // 任务定义经 extension 注册后调度器才能解析 kind(同 task-queue-native 装配顺序:先装后跑)
  app1.registry.install(react1.extension)
  const r1 = await react1.run({ agentId: 'market-researcher', input: '调研美国市场' })
  ok(r1.ok === true && r1.text === '回复:调研美国市场' && r1.model === 'fake' && r1.steps === 1, 'run 应经官方任务返回 executor 结果')
  await app1.close()
  rmSync(dir1, { recursive: true, force: true })

  // 2. 错误路径：executor 抛错 → ok:false + error(不炸任务)
  const dir2 = mkdtempSync(join(tmpdir(), 'react-err-'))
  const app2 = await createDurableApp({ stateDir: join(dir2, 'state') })
  const react2 = createNativeAgentReact(app2.harness, {
    executor: async () => {
      throw new Error('boom')
    },
  })
  app2.registry.install(react2.extension)
  const r2 = await react2.run({ agentId: 'x', input: 'y' })
  ok(r2.ok === false && r2.error === 'boom', 'executor 抛错应折算成 ok:false+error')
  await app2.close()
  rmSync(dir2, { recursive: true, force: true })

  const summary = `selftest-agent-react-native: ${passed} 项断言全部通过`
  console.log(summary)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
