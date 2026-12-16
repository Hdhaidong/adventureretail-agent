// test/selftest-telemetry-native.ts — telemetry durable native 自测（opt-in 开关 + track/count + 重开回读）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeTelemetry } from '../durable/telemetry-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'tel-native-'))
  const emitted: Array<{ name: string; data?: Record<string, unknown> }> = []

  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  const t = createNativeTelemetry(app.harness, { enabled: true, emit: (e) => emitted.push(e) })

  // 1. track（开启采集 + 委派 emit）
  await t.track('evt', { a: 1 })
  ok((await t.count()) === 1, '开启后应采集 1 条')
  ok(emitted.length === 1 && emitted[0]!.name === 'evt' && emitted[0]!.data?.a === 1, '应委派 emit')

  // 2. 关闭不采集
  const tOff = createNativeTelemetry(app.harness, { enabled: false })
  await tOff.track('x')
  ok((await tOff.count()) === 1, '关闭的实例不应新增(读取同一 Doc)')

  // 3. 持久化：重开回读
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const t2 = createNativeTelemetry(app2.harness, { enabled: true })
  ok((await t2.count()) === 1, '重开应回读事件(defineDoc 真相源)')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-telemetry-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
