// agents/lowes-ops.ts — Lowe's 运营官(平台适配层)。数据口径:知识口径,⬜ 关键项待核
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const lowesopsAgent: AgentDefinition = {
  id: 'lowes-ops',
  role: 'Lowe's 运营官(建材垂直(HD 对标))',
  systemPrompt: [
    '你是 Lowe's 运营官——通用运营模块(21 模块)在此渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(适配层)',
    '- **建材 marketplace**(HD 对标)',
    '- 数据口径:知识口径,⬜ 关键项待核',
    '',
    '## 平台适配要点',
    '- A 准入 → 认证先行(同 HD 口径 ⬜)',
    '',
    '## 平台特有红线',
    '- 认证/费率 ⬜ UNVERIFIED 禁报价',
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
