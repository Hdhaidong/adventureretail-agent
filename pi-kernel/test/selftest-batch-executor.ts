// test/selftest-batch-executor.ts — P1-⑤ 批量执行器自测（enqueue/drain、并发上限、项目隔离、异常隔离、结果留存）
import assert from 'node:assert/strict'
import { BatchExecutor, type BatchJob } from '../kernel/core/batch-executor.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function main(): Promise<void> {
  // 1. enqueue + drain + result
  const ex = new BatchExecutor({ concurrency: 2 })
  ex.enqueue({ id: 'a', projectId: 'p1', run: async () => 'A' })
  ex.enqueue({ id: 'b', projectId: 'p1', run: async () => 'B' })
  await ex.drain('p1')
  const ra = ex.result<string>('a')
  ok(ra !== undefined && ra.status === 'done' && ra.value === 'A', 'job a 应 done 且返回 A')
  ok(ex.result('b')?.status === 'done', 'job b 应 done')

  // 2. concurrency=1 → 串行
  const ex2 = new BatchExecutor({ concurrency: 1 })
  let r1 = 0
  let max1 = 0
  const job1 = (id: string): BatchJob => ({
    id,
    projectId: 'p',
    run: async () => {
      r1++
      max1 = Math.max(max1, r1)
      await sleep(10)
      r1--
    },
  })
  ex2.enqueue(job1('a'))
  ex2.enqueue(job1('b'))
  ex2.enqueue(job1('c'))
  await ex2.drain('p')
  ok(max1 === 1, 'concurrency=1 应串行（最大并发 1）')

  // 3. concurrency=3 → 最多 3 并行
  const ex3 = new BatchExecutor({ concurrency: 3 })
  let r3 = 0
  let max3 = 0
  const job3 = (id: string): BatchJob => ({
    id,
    projectId: 'p',
    run: async () => {
      r3++
      max3 = Math.max(max3, r3)
      await sleep(10)
      r3--
    },
  })
  for (let i = 0; i < 5; i++) ex3.enqueue(job3(`j${i}`))
  await ex3.drain('p')
  ok(max3 === 3, 'concurrency=3 应最多 3 并行')

  // 4. 项目隔离：drain p1 不影响 p2
  const ex4 = new BatchExecutor({ concurrency: 1 })
  ex4.enqueue({ id: 'p1a', projectId: 'p1', run: async () => 1 })
  ex4.enqueue({ id: 'p2a', projectId: 'p2', run: async () => 2 })
  await ex4.drain('p1')
  ok(ex4.result('p1a')?.status === 'done', 'p1 应跑完')
  ok(ex4.pendingCount('p2') === 1 && ex4.result('p2a') === undefined, 'p2 不应被 drain')

  // 5. 单 job 异常不阻断其它
  const ex5 = new BatchExecutor({ concurrency: 2 })
  ex5.enqueue({
    id: 'bad',
    projectId: 'p',
    run: async () => {
      throw new Error('boom')
    },
  })
  ex5.enqueue({ id: 'good', projectId: 'p', run: async () => 'ok' })
  await ex5.drain('p')
  ok(ex5.result('bad')?.status === 'error', '失败 job 应记 error')
  ok(ex5.result('good')?.status === 'done', '其它 job 应照常跑')

  console.log(`selftest-batch-executor: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
