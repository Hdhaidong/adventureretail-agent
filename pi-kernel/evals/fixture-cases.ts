// evals/fixture-cases.ts — 评估夹具(零业务红线):中性双角色 + 两用例,承载 run.ts 机制验证。
// 业务契约(20 角色用例,原 evals/cases.ts)已迁业务仓 adventure-retail-skills(pi-kernel/evals/cases.ts)。

import type { AgentDefinition } from '../kernel/types.ts'

export interface EvalCase {
  id: string
  agentId: string
  input: string
  /** faux 模式的编排回复(管线验证用) */
  fauxReply: string
  /** 质量断言:回复必须包含的关键词(全部命中才算过) */
  expectContainsAll: string[]
  /** 质量断言:回复不得出现的词 */
  expectNotContains?: string[]
}

/** 夹具角色(零业务,仅机制验证用;models 占位链满足校验,实际回复经 reactExecutor 注入) */
export const fixtureAgents: AgentDefinition[] = [
  { id: 'alpha', role: '夹具·整理者', systemPrompt: '把输入整理成要点。', models: [{ baseUrl: 'http://fixture.invalid', model: 'fixture' }] },
  { id: 'beta', role: '夹具·核对者', systemPrompt: '核对输入并给结论。', models: [{ baseUrl: 'http://fixture.invalid', model: 'fixture' }] },
]

export const evalCases: EvalCase[] = [
  { id: 'fx-alpha', agentId: 'alpha', input: '把「A B C」整理成要点', fauxReply: '要点:A/B/C', expectContainsAll: ['A'], expectNotContains: [] },
  { id: 'fx-beta', agentId: 'beta', input: '核对 2+2 是否等于 4', fauxReply: '核对结论:2+2=4', expectContainsAll: ['4'], expectNotContains: [] },
]
