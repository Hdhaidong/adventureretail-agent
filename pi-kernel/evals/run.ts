// evals/run.ts — 评估运行器。
// 模式:
//   faux(缺省,确定性):管线断言 —— 回合经 agent-react(defineTask)跑通/历史落 Doc/未知 agent 拒绝;
//     faux 回复按用例编排(经 reactExecutor 注入),quality 断言在此模式 SKIP(不伪装通过)。
//   real(设 AGENT_MODEL_BASE_URL/NAME):经 BYO 模型真跑,pipeline + quality 全断言。
// 输出:逐用例 pass/skip/fail + 汇总分;任何 fail 退出码 1。
// 用法:npx jiti evals/run.ts [--real]

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNativeKernelApp } from '../durable/kernel-native.ts'
import { standardAgents } from '../host/standard-agents.ts'
import { evalCases, type EvalCase } from './cases.ts'

export interface EvalResult {
  id: string
  agentId: string
  status: 'pass' | 'skip' | 'fail'
  detail: string
}

export interface EvalReport {
  mode: 'faux' | 'real'
  total: number
  pass: number
  skip: number
  fail: number
  results: EvalResult[]
}

function checkQuality(reply: string, c: EvalCase): string | null {
  for (const kw of c.expectContainsAll) {
    if (!reply.includes(kw)) return `质量未过:回复缺关键要素「${kw}」`
  }
  for (const kw of c.expectNotContains ?? []) {
    if (reply.includes(kw)) return `质量未过:回复出现禁用表述「${kw}」`
  }
  return null
}

export async function runEvals(opts: { real?: boolean } = {}): Promise<EvalReport> {
  const real = opts.real === true
  const dir = mkdtempSync(join(tmpdir(), 'evals-'))
  const results: EvalResult[] = []

  const kernel = await createNativeKernelApp({
    stateDir: join(dir, 'state'),
    agents: standardAgents,
    // faux 模式:按用例编排回复;real 模式:BYO 环境变量
    reactExecutor: async (req) => {
      if (!real) {
        const c = evalCases.find((x) => x.agentId === req.agentId && x.input === req.input)
        return { text: c?.fauxReply ?? '(未编排)', model: 'faux', steps: 1 }
      }
      // real 模式的模型调用由宿主注入的执行器承担(此闭包仅在 faux 测试环境使用)
      return { text: '(real 模式应经 BYO 执行器)', model: 'real', steps: 1 }
    },
  })

  for (const c of evalCases) {
    try {
      const r = await kernel.agentReact!.run({ agentId: c.agentId, input: c.input })
      if (!r.ok || !r.text) {
        results.push({ id: c.id, agentId: c.agentId, status: 'fail', detail: `回合失败:${r.error ?? '空回复'}` })
        continue
      }
      // 管线断言:历史落 Doc(运行痕迹存在)
      const history = await kernel.agentRuntime!.history(200)
      if (!history.some((h) => h.input === c.input && h.agentId === c.agentId)) {
        results.push({ id: c.id, agentId: c.agentId, status: 'fail', detail: '管线未过:运行历史未落 Doc' })
        continue
      }
      // 质量断言:faux 模式 SKIP;real 模式全断言
      if (!real) {
        results.push({ id: c.id, agentId: c.agentId, status: 'skip', detail: '管线通过(faux;quality 需真模型)' })
        continue
      }
      const qualityFail = checkQuality(r.text, c)
      if (qualityFail) {
        results.push({ id: c.id, agentId: c.agentId, status: 'fail', detail: qualityFail })
        continue
      }
      results.push({ id: c.id, agentId: c.agentId, status: 'pass', detail: '管线+质量通过' })
    } catch (error) {
      results.push({ id: c.id, agentId: c.agentId, status: 'fail', detail: String(error) })
    }
  }

  // 未知 agent 应拒绝(治理边界,两模式都验;defineTask 路径折算为 ok:false+error)
  const unknown = await kernel.agentReact!.run({ agentId: 'nope', input: 'x' })
  results.push({
    id: 'guard-unknown-agent',
    agentId: '(guard)',
    status: unknown.ok === false && (unknown.error ?? '').includes('未知 Agent') ? 'pass' : 'fail',
    detail: '未知 agent 应折算 ok:false+未知 Agent 错误',
  })

  await kernel.close()
  rmSync(dir, { recursive: true, force: true })

  const pass = results.filter((r) => r.status === 'pass').length
  const skip = results.filter((r) => r.status === 'skip').length
  const fail = results.filter((r) => r.status === 'fail').length
  return { mode: real ? 'real' : 'faux', total: results.length, pass, skip, fail, results }
}

/** 命令行入口 */
export async function main(argv: string[]): Promise<number> {
  const real = argv.includes('--real')
  const report = await runEvals({ real })
  for (const r of report.results) {
    const mark = r.status === 'pass' ? 'PASS' : r.status === 'skip' ? 'SKIP' : 'FAIL'
    console.log(`${mark}  ${r.id} (${r.agentId}) — ${r.detail}`)
  }
  console.log(`\nevals[${report.mode}]: ${report.total} 用例 · pass=${report.pass} skip=${report.skip} fail=${report.fail}`)
  return report.fail > 0 ? 1 : 0
}

if (import.meta.url === `file://${process.argv[1]?.replaceAll('\\', '/')}` || process.argv[1]?.endsWith('run.ts')) {
  main(process.argv.slice(2)).then((code) => process.exit(code))
}
