// test/selftest-control-native.ts — 控制协议 durable native 自测（newSession/prompt/followUp/steer/abort/clearQueue）
import assert from 'node:assert/strict'
import { createNativeControl } from '../durable/control-native.ts'
import type { ControlRunner } from '../kernel/core/control-rpc.ts'
import type { AgentRunRequest, AgentRunResult } from '../kernel/core/agent-runner.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

function fakeResult(sessionId: string | null): AgentRunResult {
  return { text: 'ok', steps: 1, toolCalls: [], usage: { requests: 1, retries: 0, inputTokens: 1, outputTokens: 1 }, model: 'fake', sessionId }
}

async function main(): Promise<void> {
  const calls: AgentRunRequest[] = []
  const runner: ControlRunner = {
    run: async (req) => {
      calls.push(req)
      return fakeResult(req.sessionId ?? null)
    },
  }
  const control = createNativeControl(runner)

  // 1. newSession
  const s = await control.newSession('ops')
  ok(!!s.sessionId?.startsWith('agent:ops-'), 'newSession 应返回 agent 前缀 sessionId')

  // 2. prompt
  const p = await control.prompt('ops', 'hi', 's1')
  ok(p.text === 'ok' && calls[0]!.input === 'hi', 'prompt 应跑通并透传 input')

  // 3. followUp 缺 sessionId → reject
  await control.followUp('', 'x').then(
    () => ok(false, 'followUp 缺 sessionId 应 reject'),
    (e: Error) => ok(e.message.includes('sessionId'), 'followUp 缺 sessionId 应 reject'),
  )

  // 4. steer 排队 → 下一轮 prompt 消费
  await control.steer('s9', '转向内容')
  await control.prompt('ops', '原输入', 's9')
  ok(calls.some((c) => c.input === '转向内容'), 'steer 消息应被下一轮 prompt 消费')

  // 5. clearQueue + listSessions
  await control.clearQueue('s9')
  const ls = await control.listSessions()
  ok(Array.isArray(ls.sessions), 'listSessions 应返回数组')

  console.log(`selftest-control-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
