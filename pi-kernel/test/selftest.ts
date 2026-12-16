// test/selftest.ts — 架构自测(v2.0.0:纯计算层保留;Cordis 微内核段已随弃用层移除,见 ADR 0002;
// durable 栈用例在 selftest-durable.ts 及各 selftest-*-native.ts)。
import { strict as assert } from 'node:assert'
import { appendFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { RolloutLog } from '../kernel/core/rollout.ts'
import { ContextTracker, estimateTokens } from '../kernel/core/context.ts'
import { ModelClient } from '../kernel/core/model-client.ts'

let passed = 0
let failed = 0
async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn()
    passed++
    console.log(`  ok  ${name}`)
  } catch (error) {
    failed++
    console.error(`FAIL  ${name}\n      ${String(error)}`)
  }
}

// ---------------------------------------------------------------------------
// 9. rollout 滚存日志(codex 吸收层)
// ---------------------------------------------------------------------------
const stateDirR = join(tmpdir(), 'selftest-r').replaceAll('\\', '/')
rmSync(stateDirR, { recursive: true, force: true })

await test('rollout:追加单调 seq + 断点续写 + 半行容错', () => {
  const file = join(stateDirR, 's1', 'rollout.jsonl')
  const log = new RolloutLog(file)
  log.append('session/created', { id: 's1' })
  const second = log.append('turn/started', { turnId: 't1' })
  assert.equal(second.seq, 2)
  // 模拟进程被杀留下的半行 JSON
  appendFileSync(file, '{"seq":3,"time":"...')
  const reopened = new RolloutLog(file)
  assert.equal(reopened.load().length, 2, '半行被跳过')
  const third = reopened.append('turn/step', { type: 'call' })
  assert.equal(third.seq, 3, '续写从最后一个完整行之后开始')
  assert.deepEqual(
    reopened.load().map((e) => e.type),
    ['session/created', 'turn/started', 'turn/step'],
  )
})

// ---------------------------------------------------------------------------
// 10. context 上下文追踪(codex ContextManager/compact)
// ---------------------------------------------------------------------------
await test('context:token 估算 + 预算判断', () => {
  assert.equal(estimateTokens('abcd'), 1)
  assert.equal(estimateTokens('abc'), 1)
  const tracker = new ContextTracker({ budgetTokens: 10 })
  tracker.push({ role: 'user', text: 'a'.repeat(40) })
  assert.ok(tracker.overBudget())
})

await test('context:compact 折叠最旧非保护项,摘要原位插入,事件上报', () => {
  const events: string[] = []
  const tracker = new ContextTracker({ budgetTokens: 100, onEvent: (t) => events.push(t) })
  tracker.push({ role: 'system', text: 'A'.repeat(80), protected: true }) // 20 tokens
  tracker.push({ role: 'user', text: 'B'.repeat(160) }) // 40 tokens
  tracker.push({ role: 'assistant', text: 'C'.repeat(200) }) // 50 tokens
  assert.ok(tracker.overBudget())
  const result = tracker.compact((dropped) => `已折叠${dropped.length}条`)
  assert.ok(result)
  assert.equal(result!.dropped.length, 2, '折叠到 60% 目标线需要丢两条')
  assert.equal(tracker.list().length, 2)
  assert.equal(tracker.list()[0].text, 'A'.repeat(80), '受保护项保留在最前')
  assert.ok(tracker.list()[1].text.startsWith('已折叠'), '摘要原位插入')
  assert.ok(!tracker.overBudget())
  assert.ok(events.includes('context/compacted'))
})

await test('context:全部受保护时折叠返回 null(fail safe)', () => {
  const tracker = new ContextTracker({ budgetTokens: 10 })
  tracker.push({ role: 'system', text: 'X'.repeat(400), protected: true })
  assert.ok(tracker.overBudget())
  assert.equal(tracker.compact(() => 'x'), null)
})

// ---------------------------------------------------------------------------
// 13. model-client 模型客户端(codex ModelClient/Session)
// ---------------------------------------------------------------------------
function sseResponse(chunks: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder()
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

await test('model:SSE 流式聚合 + onDelta 增量 + usage 解析', async () => {
  const events: string[] = []
  const client = new ModelClient({
    baseUrl: 'http://mock/v1',
    model: 'test-model',
    fetchImpl: async () =>
      sseResponse([
        'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":2}}\n\n',
        'data: [DONE]\n\n',
      ]),
    onEvent: (t) => events.push(t),
  })
  const deltas: string[] = []
  const session = client.session()
  const result = await session.complete({ messages: [{ role: 'user', content: 'hi' }] }, (d) => deltas.push(d))
  assert.equal(result.text, '你好')
  assert.deepEqual(deltas, ['你', '好'])
  assert.equal(result.finishReason, 'stop')
  assert.equal(result.usage?.inputTokens, 10)
  assert.ok(events.includes('model/response'))
  assert.equal(session.getUsage().requests, 1)
})

await test('model:429 重试(采纳 Retry-After)后成功,用量聚合', async () => {
  let calls = 0
  const retries: unknown[] = []
  const client = new ModelClient({
    baseUrl: 'http://mock/v1',
    model: 'm',
    retryBaseMs: 1,
    fetchImpl: async () => {
      calls++
      if (calls <= 2) return new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } })
      return sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n'])
    },
    onEvent: (t, p) => {
      if (t === 'model/retry') retries.push(p)
    },
  })
  const session = client.session()
  const result = await session.complete({ messages: [{ role: 'user', content: 'q' }] })
  assert.equal(result.text, 'ok')
  assert.equal(calls, 3)
  assert.equal(retries.length, 2)
  const usage = session.getUsage()
  assert.equal(usage.retries, 2)
  assert.equal(usage.requests, 3)
})

await test('model:400 不重试直接失败(fail fast)', async () => {
  let calls = 0
  const client = new ModelClient({
    baseUrl: 'http://mock/v1',
    model: 'm',
    fetchImpl: async () => {
      calls++
      return new Response('bad request', { status: 400 })
    },
  })
  await assert.rejects(() => client.session().complete({ messages: [] }), /HTTP 400/)
  assert.equal(calls, 1)
})

await test('model:外部 signal 中止不重试', async () => {
  let calls = 0
  const ac = new AbortController()
  const client = new ModelClient({
    baseUrl: 'http://mock/v1',
    model: 'm',
    retryBaseMs: 1,
    fetchImpl: async () => {
      calls++
      ac.abort()
      throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })
    },
  })
  await assert.rejects(() => client.session().complete({ messages: [], signal: ac.signal }))
  assert.equal(calls, 1)
})

// ---------------------------------------------------------------------------
console.log(`\n${failed === 0 ? '全部通过' : '存在失败'}:${passed} passed, ${failed} failed`)
if (failed > 0) process.exitCode = 1
