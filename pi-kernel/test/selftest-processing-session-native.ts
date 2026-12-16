// test/selftest-processing-session-native.ts — 会话化加工 durable native 自测（defineDoc 结果持久化 + process/result + 重开回读）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeProcessingSession } from '../durable/processing-session-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'ps-native-'))
  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  const ps = createNativeProcessingSession(app.harness, {
    stages: [
      {
        name: 'chunk',
        run: (doc, ctx) => {
          ctx.chunked = true
          return `${doc.content}|chunked`
        },
      },
      { name: 'refine', run: (doc, ctx) => `${doc.content}|refined(${ctx.chunked ? 'ok' : 'no'})` },
    ],
  })

  // 1. process（顺序精炼 + ctx 共享）
  const r = await ps.process({ id: 'k1', content: 'raw' })
  ok(r.status === 'done' && r.output === 'raw|chunked|refined(ok)', 'process 应按顺序精炼且 ctx 共享')
  ok(r.stages.join(',') === 'chunk,refine', 'stages 应按声明顺序走')

  // 2. result 读取
  const got = await ps.result(r.sessionId)
  ok(got?.output === 'raw|chunked|refined(ok)', 'result 应读取加工结果')

  // 3. 持久化：重开回读
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const ps2 = createNativeProcessingSession(app2.harness, { stages: [] })
  const got2 = await ps2.result(r.sessionId)
  ok(got2?.status === 'done', '重开应回读加工结果(defineDoc 真相源)')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-processing-session-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
