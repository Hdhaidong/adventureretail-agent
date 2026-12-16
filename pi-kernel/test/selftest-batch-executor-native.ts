// test/selftest-batch-executor-native.ts — 批量执行器 durable native 自测（enqueue/drain/result/snapshot）
import assert from 'node:assert/strict'
import { createNativeBatchExecutor } from '../durable/batch-executor-native.ts'
import type { BatchJob } from '../kernel/core/batch-executor.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function main(): Promise<void> {
  const batch = createNativeBatchExecutor({ concurrency: 2 })

  // 1. enqueue + drain + result
  batch.enqueue({ id: 'a', projectId: 'p1', run: async () => 'A' })
  batch.enqueue({ id: 'b', projectId: 'p1', run: async () => 'B' })
  await batch.drain('p1')
  const ra = batch.result<string>('a')
  ok(ra !== undefined && ra.status === 'done' && ra.value === 'A', 'job a 应 done 返回 A')

  // 2. 并发上限：concurrency=1 串行
  const serial = createNativeBatchExecutor({ concurrency: 1 })
  let running = 0
  let max = 0
  const job = (id: string): BatchJob => ({
    id,
    projectId: 'p',
    run: async () => {
      running++
      max = Math.max(max, running)
      await sleep(10)
      running--
    },
  })
  serial.enqueue(job('a'))
  serial.enqueue(job('b'))
  serial.enqueue(job('c'))
  await serial.drain('p')
  ok(max === 1, 'concurrency=1 应串行')

  // 3. 项目隔离：drain p1 不影响 p2
  const iso = createNativeBatchExecutor({ concurrency: 1 })
  iso.enqueue({ id: 'x', projectId: 'p1', run: async () => 1 })
  iso.enqueue({ id: 'y', projectId: 'p2', run: async () => 2 })
  await iso.drain('p1')
  ok(iso.snapshot().some((r) => r.projectId === 'p2' && r.pending === 1), 'p2 不应被 drain')

  console.log(`selftest-batch-executor-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
