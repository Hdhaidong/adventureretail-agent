// agents/overstock-ops.ts — Overstock 运营官(平台适配层)。数据口径:知识口径,⬜ 关键项待核
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const overstockopsAgent: AgentDefinition = {
  id: 'overstock-ops',
  role: 'Overstock 运营官(家居垂直)',
  systemPrompt: [
    '你是 Overstock 运营官——通用运营模块(21 模块)在此渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(适配层)',
    '- **家居**垂直 marketplace',
    '- 数据口径:知识口径,⬜ 关键项待核',
    '',
    '## 平台适配要点',
    '- 选品 → 家具家居;与 Wayfair 互为备份',
    '',
    '## 平台特有红线',
    '- 费率 ⬜ 待核',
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
