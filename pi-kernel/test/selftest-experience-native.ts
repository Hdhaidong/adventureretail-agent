// test/selftest-experience-native.ts — 自进化 durable native 自测（defineDoc 持久化 + record/recall/evolve + 重开回读）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeExperience } from '../durable/experience-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'exp-native-'))
  const app = await createDurableApp({ stateDir: dir })
  const exp = createNativeExperience(app.harness)

  // 1. record
  await exp.record({ task: '调研美国小家电市场', approach: '用 ecom-ops-us 查渠道', result: 'ok', lesson: '先查渠道生死清单再下结论', tags: ['调研', '美国'] })
  await exp.record({ task: '调研美国小家电市场', approach: '直接拍脑袋', result: 'failed', lesson: '不要跳过数据查证', tags: ['调研', '美国'] })
  await exp.record({ task: '选品分析螺丝', approach: '用 buyer-pool-mining', result: 'ok', lesson: '按 3 国 6 格打分', tags: ['选品', '螺丝'] })

  // 2. recall（成功优先）
  const r1 = await exp.recall('美国小家电市场调研')
  ok(r1.length >= 2 && r1[0]!.entry.result === 'ok', 'recall 应命中且成功优先')

  // 3. evolve
  const ev = await exp.evolve('美国小家电市场')
  ok(ev.matched >= 2 && ev.okCount === 1 && ev.bestPractice.includes('先查渠道'), 'evolve 应聚合成功教训')

  // 4. 持久化：重开 app 回读
  const app2 = await createDurableApp({ stateDir: dir })
  const exp2 = createNativeExperience(app2.harness)
  const r2 = await exp2.recall('美国小家电市场')
  ok(r2.length >= 2, '重开应回读持久化经验（defineDoc 真相源）')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-experience-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
