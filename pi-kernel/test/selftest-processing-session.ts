// test/selftest-processing-session.ts — P1-⑧ 会话化加工自测（stage 顺序精炼、ctx 共享、异常隔离、结果留存）
import assert from 'node:assert/strict'
import { ProcessingSessionFactory } from '../kernel/core/processing-session.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // 1. 按顺序精炼 + ctx 会话级共享 + 结果留存
  const f = new ProcessingSessionFactory({
    stages: [
      {
        name: 'chunk',
        run: (doc, ctx) => {
          ctx.chunked = true
          return `${doc.content}|chunked`
        },
      },
      {
        name: 'refine',
        run: (doc, ctx) => `${doc.content}|refined(${ctx.chunked ? 'ctx-ok' : 'ctx-missing'})`,
      },
      { name: 'index', run: (doc) => `${doc.content}|indexed` },
    ],
  })
  const r = await f.process({ id: 'k1', content: 'raw' })
  ok(r.status === 'done', '应 done')
  ok(r.stages.join(',') === 'chunk,refine,index', 'stages 应按声明顺序走')
  ok(r.output === 'raw|chunked|refined(ctx-ok)|indexed', '输出应按 stage 顺序累加且 ctx 共享')
  ok(f.result(r.sessionId) === r, '结果应按 sessionId 留存')

  // 2. 单 stage 异常 → error + 失败前部分输出与 stage 序列
  const f2 = new ProcessingSessionFactory({
    stages: [
      { name: 'a', run: (doc) => `${doc.content}|a` },
      {
        name: 'b',
        run: () => {
          throw new Error('boom')
        },
      },
      { name: 'c', run: (doc) => `${doc.content}|c` },
    ],
  })
  const r2 = await f2.process({ id: 'k2', content: 'x' })
  ok(r2.status === 'error' && r2.error === 'boom', '异常应记 error')
  ok(r2.stages.join(',') === 'a', '异常前的 stage 应保留')
  ok(r2.output === 'x|a', '异常时输出应为失败前部分结果')

  console.log(`selftest-processing-session: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
