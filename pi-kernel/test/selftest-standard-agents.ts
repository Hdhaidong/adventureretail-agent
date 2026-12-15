// test/selftest-standard-agents.ts — 标准 agent 自测（v2.0.0：20 角色 + 经 kernel-native defineTask 真跑通）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { standardAgents } from '../host/standard-agents.ts'
import { validateAgentDefinition } from '../kernel/core/agent-runner.ts'
import { createNativeKernelApp } from '../durable/kernel-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // 1. 目录校验
  ok(standardAgents.length === 20, '应有 20 个标准 agent')
  const ids = standardAgents.map((a) => a.id)
  ok(new Set(ids).size === 20, 'id 应唯一')
  ok(ids.includes('market-researcher') && ids.includes('customer-service') && ids.includes('video-editor'), '应含首批与第二批的代表 id')
  for (const def of standardAgents) {
    validateAgentDefinition(def)
    ok(def.systemPrompt.length > 50, `${def.id} 应有完整 systemPrompt`)
    ok((def.allowedTools ?? []).length > 0, `${def.id} 应有工具白名单`)
    ok((def.skills ?? []).length > 0, `${def.id} 应指向至少一个 skill`)
  }

  // 2. 可运行烟测：经 kernel-native(defineTask 承载) 跑通一个标准 agent
  const stateDir = mkdtempSync(join(tmpdir(), 'std-agent-'))
  const kernel = await createNativeKernelApp({
    stateDir,
    agents: standardAgents,
    reactExecutor: async () => ({ text: '调研结论：美国小家电市场容量约 90 亿美元。', model: 'fake', steps: 1 }),
  })
  const result = await kernel.agentReact!.run({ agentId: 'market-researcher', input: '调研美国小家电市场' })
  ok(result.ok === true && result.text!.includes('调研结论'), '标准 agent 应经 kernel-native defineTask 跑通')
  ok((result.steps ?? 0) >= 1, '至少 1 步')
  ok((await kernel.agentRuntime!.history()).some((h) => h.agentId === 'market-researcher'), '运行历史应落 Doc')
  await kernel.close()
  rmSync(stateDir, { recursive: true, force: true })

  console.log(`selftest-standard-agents: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
