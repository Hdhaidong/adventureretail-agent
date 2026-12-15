// test/selftest-telemetry.ts — P2-⑩ telemetry opt-in 自测（缺省关闭、开启采集+委派、emit 异常隔离、快照）
import assert from 'node:assert/strict'
import { Telemetry } from '../kernel/core/telemetry.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // 1. 缺省关闭：不采集
  const t1 = new Telemetry()
  t1.track('x')
  ok(t1.count() === 0, '缺省关闭应不采集')

  // 2. enabled=true：采集 + 委派 emit
  const emitted: Array<{ name: string; data?: Record<string, unknown> }> = []
  const t2 = new Telemetry({ enabled: true, emit: (e) => emitted.push(e) })
  t2.track('evt', { a: 1 })
  ok(t2.count() === 1, '开启后应采集')
  ok(emitted.length === 1 && emitted[0].name === 'evt' && emitted[0].data?.a === 1, '应委派 emit')

  // 3. emit 抛异常不阻断采集
  const t3 = new Telemetry({
    enabled: true,
    emit: () => {
      throw new Error('boom')
    },
  })
  t3.track('x')
  ok(t3.count() === 1, 'emit 异常不阻断采集')

  // 4. snapshot 返回缓冲
  ok(t2.snapshot().length === 1, 'snapshot 应返回缓冲')

  console.log(`selftest-telemetry: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
