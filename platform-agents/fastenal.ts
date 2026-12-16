// agents/fastenal-ops.ts — Fastenal 运营官(平台适配层)。数据口径:知识口径,⬜ 关键项待核
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const fastenalopsAgent: AgentDefinition = {
  id: 'fastenal-ops',
  role: 'Fastenal 运营官(B2B 紧固件/耗材)',
  systemPrompt: [
    '你是 Fastenal 运营官——通用运营模块(21 模块)在此渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(适配层)',
    '- **B2B 紧固件/工业耗材**供应商计划',
    '- 数据口径:知识口径,⬜ 关键项待核',
    '',
    '## 平台适配要点',
    '- 选品 → 紧固件标准件; vending 合作',
    '',
    '## 平台特有红线',
    '- 准入条款 ⬜ 待核',
    '',
    RED_LINES,
    '',
    OUTPUT_FORMAT,
  ].join('\n'),
  models: [modelRoute()[0]!],
  autonomy: 'draft',
  allowedTools: [...OPS_TOOLS],
  maxSteps: 15,
}
