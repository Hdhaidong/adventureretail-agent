// agents/michaels-ops.ts — Michaels 运营官(平台适配层)。数据口径:知识口径,⬜ 关键项待核
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const michaelsopsAgent: AgentDefinition = {
  id: 'michaels-ops',
  role: 'Michaels 运营官(手工艺/垂直)',
  systemPrompt: [
    '你是 Michaels 运营官——通用运营模块(21 模块)在此渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(适配层)',
    '- **手工艺**垂直 marketplace(MakerPlace)',
    '- 数据口径:知识口径,⬜ 关键项待核',
    '',
    '## 平台适配要点',
    '- 选品 → 手工/DIY 品类',
    '',
    '## 平台特有红线',
    '- MakerPlace 条款 ⬜ 待核',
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
