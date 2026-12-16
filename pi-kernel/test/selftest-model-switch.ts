// test/selftest-model-switch.ts — /model 会话热切换自测(协议层 onSetModel 契约 + native 层 durable configure 落地)
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ControlRpc, type ControlRunner } from '../kernel/core/control-rpc.ts'
import { createNativeKernelApp } from '../durable/kernel-native.ts'
import { nativeAssistant } from '../host/native-agents.ts'
import type { AgentRunRequest, AgentRunResult } from '../kernel/core/agent-runner.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function cleanup(path: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    try {
      rmSync(path, { recursive: true, force: true })
      return
    } catch (error) {
      if (i === 4) return
      await new Promise((r) => setTimeout(r, 200))
    }
  }
}

function fakeRunner(): ControlRunner {
  return {
    run: async (req: AgentRunRequest): Promise<AgentRunResult> => ({
      text: `echo:${req.input}`,
      steps: 1,
      toolCalls: [],
      usage: { requests: 1, retries: 0, inputTokens: 1, outputTokens: 1 },
      model: 'fake',
      sessionId: req.sessionId ?? null,
    }),
  }
}

async function main(): Promise<void> {
  // ① 协议层:set_model → onSetModel 回调 + 应答帧回带 model
  const captured: string[] = []
  const rpc = new ControlRpc({ runner: fakeRunner(), onSetModel: (m) => captured.push(m) })
  const resp = await rpc.handleLine(JSON.stringify({ id: 1, method: 'set_model', params: { model: 'faux-2' } }))
  ok(resp.ok === true && (resp.result as { model?: string }).model === 'faux-2', 'set_model 应答帧应回带 model')
  ok(captured[0] === 'faux-2', 'onSetModel 回调应收 到模型 id')

  // ② 协议层:缺 model 诚实报错
  const bad = await rpc.handleLine(JSON.stringify({ id: 2, method: 'set_model', params: {} }))
  ok(bad.ok === false && (bad.error ?? '').includes('缺 model'), '缺 model 应按协议报错')

  // ③ native 层:setModel 落 durable configure(不抛错即接线成功)+ 后续 prompt 仍可用
  const dir = mkdtempSync(join(tmpdir(), 'model-switch-'))
  try {
    const kernel = await createNativeKernelApp({
      stateDir: join(dir, 'state'),
      agents: [nativeAssistant],
      reactExecutor: async (req) => ({ text: `ok:${req.input}`, model: 'fake', steps: 1 }),
    })
    try {
      ok(typeof kernel.control!.setModel === 'function', 'native 控制面应暴露 setModel')
      await kernel.control!.setModel('faux-1')
      const p = await kernel.control!.prompt('assistant', '切换后仍在?')
      ok(p.text!.startsWith('ok:'), '热切换后 prompt 应照常工作')
    } finally {
      await kernel.close()
    }
  } finally {
    await cleanup(dir)
  }

  console.log(`selftest-model-switch: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
