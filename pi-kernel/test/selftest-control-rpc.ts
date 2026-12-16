// test/selftest-control-rpc.ts — P0-② 控制协议核心自测（ControlRpc：new_session/prompt/follow_up/steer/abort/clear_queue）
import assert from 'node:assert/strict'
import { ControlRpc, type ControlRunner } from '../kernel/core/control-rpc.ts'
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

class SlowRunner implements ControlRunner {
  aborted = false
  async run(req: AgentRunRequest): Promise<AgentRunResult> {
    await new Promise<void>((_resolve, reject) => {
      const onAbort = () => {
        this.aborted = true
        reject(new Error('aborted'))
      }
      if (req.signal?.aborted) return onAbort()
      req.signal?.addEventListener('abort', onAbort, { once: true })
    })
    return fakeResult(req.sessionId ?? null)
  }
}

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // 1. new_session
  const r1 = await new ControlRpc({ runner: new RecordingRunner() }).handleLine(
    JSON.stringify({ id: 1, method: 'new_session', params: { agentId: 'ops' } }),
  )
  ok(r1.ok && typeof r1.result?.sessionId === 'string' && r1.result.sessionId.startsWith('agent:ops-'), 'new_session 应返回 agent 前缀 sessionId')

  // 2. prompt（带 sessionId + input）
  const runner = new RecordingRunner()
  const rpc = new ControlRpc({ runner })
  const r2 = await rpc.handleLine(JSON.stringify({ id: 2, method: 'prompt', params: { agentId: 'ops', input: 'hi', sessionId: 's1' } }))
  ok(r2.ok && r2.result?.text === 'ok', 'prompt 应跑通返回 text')
  ok(runner.calls[0]?.sessionId === 's1' && runner.calls[0]?.input === 'hi', 'prompt 应透传 sessionId 与 input')

  // 3. follow_up 缺 sessionId 报错
  const r3 = await rpc.handleLine(JSON.stringify({ id: 3, method: 'follow_up', params: { input: 'x' } }))
  ok(!r3.ok && (r3.error ?? '').includes('sessionId'), 'follow_up 缺 sessionId 应报错')

  // 4. steer：排队转向消息 + 打断运行中会话
  const slow = new SlowRunner()
  const rpc4 = new ControlRpc({ runner: slow })
  const runP = rpc4.handleLine(JSON.stringify({ id: 4, method: 'prompt', params: { agentId: 'ops', input: 'go', sessionId: 's9' } })).catch(() => ({ id: 4, ok: false }))
  await new Promise((r) => setTimeout(r, 30))
  const steerP = rpc4.handleLine(JSON.stringify({ id: 5, method: 'steer', params: { sessionId: 's9', message: '转向' } }))
  await Promise.all([runP, steerP])
  ok(slow.aborted, 'steer 应打断运行中会话')
  ok(rpc4.steerPendingCount('s9') === 1, 'steer 消息应入队')

  // 5. 下一轮 prompt 消费 steer 消息作为输入
  const rpc5 = new ControlRpc({ runner: new RecordingRunner() })
  await rpc5.handleLine(JSON.stringify({ method: 'steer', params: { sessionId: 's2', message: '转向内容' } }))
  const rec = new RecordingRunner()
  const rpc5b = new ControlRpc({ runner: rec })
  // 用同一实例，steer 与 prompt 都走 rpc5b —— 先 steer 再 prompt
  const rr = new RecordingRunner()
  const rpc6 = new ControlRpc({ runner: rr })
  await rpc6.handleLine(JSON.stringify({ method: 'steer', params: { sessionId: 's6', message: '转向内容' } }))
  await rpc6.handleLine(JSON.stringify({ method: 'prompt', params: { agentId: 'ops', input: '原输入', sessionId: 's6' } }))
  ok(rr.calls[0]?.input === '转向内容', 'prompt 应优先消费 steer 消息作为输入')

  // 6. clear_queue
  const r6 = await rpc6.handleLine(JSON.stringify({ method: 'clear_queue', params: { sessionId: 's6' } }))
  ok(r6.ok, 'clear_queue 应返回 ok')

  // 7. 非法 JSON + 未知命令
  const r7 = await rpc6.handleLine('not-json')
  ok(!r7.ok && (r7.error ?? '').includes('非法'), '非法 JSONL 应报错')
  const r8 = await rpc6.handleLine(JSON.stringify({ method: 'nope' }))
  ok(!r8.ok, '未知命令应报错')

  // 8. list_sessions
  const r9 = await rpc6.handleLine(JSON.stringify({ method: 'list_sessions' }))
  ok(r9.ok && Array.isArray(r9.result?.sessions), 'list_sessions 应返回数组')

  console.log(`selftest-control-rpc: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
