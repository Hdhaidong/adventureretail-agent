// test/selftest-native-agents.ts — 原生角色目录自测(零业务):定义校验 + kernel-native defineTask 真跑 + 未知角色拒绝
// (替代 selftest-standard-agents:20 业务角色目录已迁业务仓 adventure-retail-skills。)
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNativeKernelApp } from '../durable/kernel-native.ts'
import { nativeAssistant } from '../host/native-agents.ts'
import { validateAgentDefinition } from '../kernel/core/agent-runner.ts'
import type { AgentDefinition } from '../kernel/types.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

/** 夹具第二角色(零业务) */
const betaAgent: AgentDefinition = {
  id: 'beta',
  role: '夹具·核对者',
  systemPrompt: '核对输入并给结论。',
  models: [{ baseUrl: 'http://fixture.invalid', model: 'fixture' }],
}

async function main(): Promise<void> {
  // ① 定义校验:合法通过 / 缺 systemPrompt 拒绝
  ok(((): boolean => {
    try {
      validateAgentDefinition(nativeAssistant)
      validateAgentDefinition(betaAgent)
      return true
    } catch {
      return false
    }
  })(), '合法定义应通过校验')
  ok(((): boolean => {
    try {
      validateAgentDefinition({ ...betaAgent, systemPrompt: '' })
      return false
    } catch {
      return true
    }
  })(), '空 systemPrompt 应被校验拒绝')

  // ② 经 kernel-native defineTask 真跑通(agent-react)
  const stateDir = mkdtempSync(join(tmpdir(), 'native-agents-'))
  const kernel = await createNativeKernelApp({
    stateDir,
    agents: [nativeAssistant, betaAgent],
    reactExecutor: async (req) => ({ text: `已处理:${req.input}`, model: 'fake', steps: 1 }),
  })
  const r = await kernel.agentReact!.run({ agentId: 'beta', input: '核对 1+1' })
  ok(r.ok === true && r.text!.includes('已处理'), 'agent 回合应真跑通')
  ok((await kernel.agentRuntime!.history()).some((h) => h.agentId === 'beta'), '运行历史应落 Doc')

  // ③ 未知角色拒绝(治理)
  const bad = await kernel.agentReact!.run({ agentId: 'nope', input: 'x' })
  ok(bad.ok === false, '未知角色应被拒绝')

  await kernel.close()
  rmSync(stateDir, { recursive: true, force: true })
  console.log(`selftest-native-agents: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
