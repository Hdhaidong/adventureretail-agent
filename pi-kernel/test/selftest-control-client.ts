// test/selftest-control-client.ts — P0-② SDK 客户端自测（ControlClient ↔ ControlRpc 经 in-process bridge 走 JSONL）
import assert from 'node:assert/strict'
import { ControlRpc, type ControlRunner } from '../kernel/core/control-rpc.ts'
import { ControlClient } from '../kernel/core/control-client.ts'
import type { AgentRunRequest, AgentRunResult } from '../kernel/core/agent-runner.ts'

function fakeResult(sessionId: string | null): AgentRunResult {
  return { text: 'ok', steps: 1, toolCalls: [], usage: { requests: 1, retries: 0, inputTokens: 1, outputTokens: 1 }, model: 'fake', sessionId }
}

class RecordingRunner implements ControlRunner {
  calls: AgentRunRequest[] = []
  async run(req: AgentRunRequest): Promise<AgentRunResult> {
    this.calls.push(req)
    return fakeResult(req.sessionId ?? null)
  }
}

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

/** 把 ControlRpc 接成「发一行收一行」的双工通道，模拟子进程 stdin/stdout */
function bridge(rpc: ControlRpc): { send: (line: string) => void; onMessage: (h: (line: string) => void) => void } {
  let handler: ((line: string) => void) | null = null
  return {
    send: (line: string) => {
      void rpc.handleLine(line).then((resp) => handler?.(JSON.stringify(resp)))
    },
    onMessage: (h: (line: string) => void) => {
      handler = h
    },
  }
}

async function main(): Promise<void> {
  const runner = new RecordingRunner()
  const client = new ControlClient(bridge(new ControlRpc({ runner })))

  // newSession
  const s = await client.newSession('ops')
  ok(!!s.sessionId?.startsWith('agent:ops-'), 'client.newSession 应返回 agent 前缀 sessionId')

  // prompt（带 sessionId）
  const p = await client.prompt('ops', '你好', 's1')
  ok(p.text === 'ok', 'client.prompt 应返回 text')

  // followUp 缺 sessionId → reject
  await client.followUp('', 'x').then(
    () => ok(false, 'followUp 缺 sessionId 应 reject'),
    (e: Error) => ok(e.message.includes('sessionId'), 'followUp 缺 sessionId 应 reject 且带提示'),
  )

  // steer → 下一轮 prompt 消费
  await client.steer('s2', '转向内容')
  await client.prompt('ops', '原输入', 's2')
  ok(runner.calls.some((c) => c.input === '转向内容'), 'steer 消息应被下一轮 prompt 消费')

  // clearQueue + listSessions
  await client.clearQueue('s2')
  const ls = await client.listSessions()
  ok(Array.isArray(ls.sessions), 'client.listSessions 应返回数组')

  console.log(`selftest-control-client: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
