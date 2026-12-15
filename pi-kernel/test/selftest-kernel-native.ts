// test/selftest-kernel-native.ts — 纯 pi-durable 装配根自测：13 模块同装一个 app，跨服务协作 + 先装后跑 + 重开持久
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNativeKernelApp } from '../durable/kernel-native.ts'
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { randomUUID } from 'node:crypto'
import type { AgentDefinition } from '../kernel/types.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'kernel-native-'))
  const agents: AgentDefinition[] = [
    { id: 'market-researcher', role: '市场调研员', systemPrompt: 'p', models: [{ baseUrl: 'http://m/v1', model: 'm' }] },
  ]

  const kernel = await createNativeKernelApp({
    stateDir: join(dir, 'state'),
    agents,
    reactExecutor: async (req) => ({ text: `回复:${req.input}`, model: 'fake', steps: 1 }),
  })

  // 1. 全部服务就位
  ok(kernel.experience && kernel.packages && kernel.processing && kernel.hotReload && kernel.mcp && kernel.batch && kernel.telemetry, '核心服务应全装配')
  ok(kernel.agentRuntime && kernel.agentReact && kernel.control && kernel.agentPause && kernel.mesh && kernel.mailer, 'agent 面应全装配')

  // 2. 跨服务协作：experience 记录 → 召回
  await kernel.experience.record({ task: '调研美国市场', approach: '查渠道', result: 'ok', lesson: '先查生死清单' })
  const recalled = await kernel.experience.recall('美国市场调研')
  ok(recalled.length === 1, 'experience 应可记录并召回')

  // 3. defineTask 先装后跑：agent-react 经官方任务执行
  const r = await kernel.agentReact!.run({ agentId: 'market-researcher', input: '调研美国市场' })
  ok(r.ok === true && r.text === '回复:调研美国市场', 'agent-react 应先装后跑成功')

  // 4. mesh 委派治理
  const d = await kernel.mesh.delegate({ parentId: 'director', childId: 'market-researcher', parentDepth: 0, autonomyParent: 'draft', autonomyChild: 'draft', task: '调研' })
  ok(d.depth === 1, 'mesh 委派应成功')

  // 5. telemetry opt-in(缺省关)
  await kernel.telemetry.track('evt')
  ok((await kernel.telemetry.count()) === 0, 'telemetry 缺省应不采集')

  // 6. durable 会话全链(submit → faux 模型 → entries 读回)
  kernel.faux!.setResponses([fauxAssistantMessage('你好,我是 Adventure Retail 助手')])
  const sub = await kernel.app.root.submit({ type: 'input', content: '你好', requestId: randomUUID() }, BACKGROUND_CONTEXT)
  await sub.wait(BACKGROUND_CONTEXT)
  const page = await kernel.app.root.entries({ order: 'ascending' }, 50, undefined, BACKGROUND_CONTEXT)
  const messageText = (m: unknown): string => {
    const content = (m as { content?: unknown }).content
    if (typeof content === 'string') return content
    if (!Array.isArray(content)) return ''
    return content
      .map((p) => (p && typeof p === 'object' && (p as { type?: string }).type === 'text' ? String((p as { text?: string }).text ?? '') : ''))
      .filter(Boolean)
      .join('\n')
  }
  const assistantTexts = page.items
    .filter((e) => e.kind !== 'pi.user')
    .map((e) => (e.model ?? []).map((m) => messageText(m)).filter(Boolean).join('\n'))
  ok(assistantTexts.some((t) => t.includes('Adventure Retail 助手')), 'durable 会话应跑通并读回助手回复')

  // 7. 重开持久(experience 跨重启)
  await kernel.close()
  const kernel2 = await createNativeKernelApp({ stateDir: join(dir, 'state'), agents, reactExecutor: async () => ({ text: 'x', model: 'm', steps: 1 }) })
  ok((await kernel2.experience.recall('美国市场')).length >= 1, '重开应回读经验(defineDoc;含 react 自动记录)')
  await kernel2.close()

  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-kernel-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
