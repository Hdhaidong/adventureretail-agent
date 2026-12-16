// test/selftest-experience.ts — 自进化（经验积累）自测：record / recall / evolve / injectExperiences
import assert from 'node:assert/strict'
import { ExperienceStore, injectExperiences } from '../kernel/core/experience.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const store = new ExperienceStore()

  // 1. record
  store.record({ task: '调研美国小家电市场', approach: '用 ecom-ops-us 查渠道', result: 'ok', lesson: '先查渠道生死清单再下结论', tags: ['调研', '美国', '小家电'] })
  store.record({ task: '调研美国小家电市场', approach: '直接拍脑袋', result: 'failed', lesson: '不要跳过数据查证', tags: ['调研', '美国'] })
  store.record({ task: '选品分析螺丝', approach: '用 buyer-pool-mining', result: 'ok', lesson: '按 3 国 6 格打分', tags: ['选品', '螺丝'] })
  ok(store.count() === 3, 'record 应落 3 条')

  // 2. recall（关键词匹配 + 成功优先）
  const r1 = store.recall('美国小家电市场调研')
  ok(r1.length >= 2, 'recall 应命中相关经验')
  ok(r1[0]!.entry.result === 'ok', 'recall 应把成功经验排前面')

  // 3. evolve（聚合成功教训）
  const ev = store.evolve('美国小家电市场')
  ok(ev.matched >= 2 && ev.okCount === 1, 'evolve 应统计匹配与成功数')
  ok(ev.bestPractice.includes('先查渠道生死清单'), 'evolve 应沉淀成功教训')

  // 4. injectExperiences
  const prompt = '你是市场调研员'
  const injected = injectExperiences(prompt, r1)
  ok(injected.includes('历史经验') && injected.includes('先查渠道'), 'injectExperiences 应把经验注入提示词')
  ok(injectExperiences(prompt, []) === prompt, '无经验时应原样返回')

  console.log(`selftest-experience: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
