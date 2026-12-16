// test/selftest-agent-runtime-native.ts — Agent 运行时 durable native 自测（run 落历史 + list + history 重开回读）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeAgentRuntime } from '../durable/agent-runtime-native.ts'
import type { AgentDefinition } from '../kernel/types.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'agent-native-'))
  const agents: AgentDefinition[] = [
    { id: 'market-researcher', role: '市场调研员', systemPrompt: 'p', models: [{ baseUrl: 'http://m/v1', model: 'm' }] },
    { id: 'customer-service', role: '客服专员', systemPrompt: 'p', models: [{ baseUrl: 'http://m/v1', model: 'm' }] },
  ]
  const calls: Array<{ agentId: string; input: string }> = []
  const runner = async (req: { agentId: string; input: string; sessionId?: string }) => {
    calls.push({ agentId: req.agentId, input: req.input })
    return { text: `回复:${req.input}`, model: 'fake', steps: 1, sessionId: req.sessionId ?? null }
  }

  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  const rt = createNativeAgentRuntime(app.harness, { agents, runner })

  // 1. list
  ok(rt.list().length === 2 && rt.list()[0]!.id === 'market-researcher', 'list 应返回 2 个 agent')

  // 2. run + 历史落 Doc
  const r = await rt.run('market-researcher', '调研美国市场')
  ok(r.text === '回复:调研美国市场' && calls[0]!.agentId === 'market-researcher', 'run 应透传 agentId/input')
  ok((await rt.history()).length === 1, 'run 后历史应含 1 条')

  // 3. 持久化：重开回读历史
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const rt2 = createNativeAgentRuntime(app2.harness, { agents, runner })
  const h2 = await rt2.history()
  ok(h2.length === 1 && h2[0]!.agentId === 'market-researcher', '重开应回读运行历史(defineDoc)')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-agent-runtime-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
