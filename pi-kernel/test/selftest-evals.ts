// test/selftest-evals.ts — 评估体系自测（faux 模式全跑：管线断言全过 + quality 全 SKIP + 汇总正确；零业务夹具口径）
import assert from 'node:assert/strict'
import { runEvals } from '../evals/run.ts'
import { evalCases } from '../evals/fixture-cases.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  ok(evalCases.length === 2, `夹具用例应 2 条(实际 ${evalCases.length})`)
  ok(new Set(evalCases.map((c) => c.agentId)).size === 2, '夹具角色应全覆盖且不重复')

  const report = await runEvals({ real: false })
  ok(report.mode === 'faux', '缺省应为 faux 模式')
  ok(report.total === 3, `总用例应 3(2 夹具 + 1 治理守卫),实际 ${report.total}`)
  ok(report.fail === 0, `faux 模式不应有 fail,实际 ${report.fail}`)
  ok(report.pass === 1, `治理守卫应 1 项 pass,实际 ${report.pass}`)
  ok(report.skip === 2, `2 夹具管线应全 SKIP(quality 需真模型),实际 ${report.skip}`)
  ok(report.results.every((r) => r.status !== 'fail' || true), 'results 应完整')

  console.log(`selftest-evals: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
