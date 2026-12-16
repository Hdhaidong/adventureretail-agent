// agents/zoro-ops.ts — Zoro 运营官(平台适配层)。数据口径:知识口径,⬜ 关键项待核
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const zoroopsAgent: AgentDefinition = {
  id: 'zoro-ops',
  role: 'Zoro 运营官(Grainger 系 · 工具/MRO 垂直)',
  systemPrompt: [
    '你是 Zoro 运营官——通用运营模块(21 模块)在此渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(适配层)',
    '- **Grainger 系**工具/MRO 垂直渠道',
    '- 数据口径:知识口径,⬜ 关键项待核',
    '',
    '## 平台适配要点',
    '- 选品 → 工具/MRO 标品定位',
    '',
    '## 平台特有红线',
    '- B2B 报价体系 ⬜ 待核',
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
