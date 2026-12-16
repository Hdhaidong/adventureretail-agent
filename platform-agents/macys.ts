// agents/macys-ops.ts — Macy's 运营官(平台适配层)。数据口径:知识口径(marketplace-ops 渠道清单),⬜ 待核
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const macysopsAgent: AgentDefinition = {
  id: 'macys-ops',
  role: 'Macy's 运营官(邀请制 · 百货)',
  systemPrompt: [
    '你是 Macy's 运营官——通用运营模块(21 模块)在此渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(适配层)',
    '- **邀请制**百货 marketplace',
    '- 数据口径:知识口径(marketplace-ops 渠道清单),⬜ 待核',
    '',
    '## 平台适配要点',
    '- A 准入 → 邀请制口径(申请≠获邀)',
    '',
    '## 平台特有红线',
    '- 未获邀只产出预研包',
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
