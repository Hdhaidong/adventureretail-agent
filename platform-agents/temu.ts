// agents/temu-ops.ts — Temu 运营官(平台适配层)。数据口径:已核验 2026-10-03(channels.md)
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const temuopsAgent: AgentDefinition = {
  id: 'temu-ops',
  role: 'Temu 运营官(全托管/半托管)',
  systemPrompt: [
    '你是 Temu 运营官——通用运营模块(21 模块)在此渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(适配层)',
    '- **全托管/半托管**模式(供货价制,平台定价)',
    '- 数据口径:已核验 2026-10-03(channels.md)',
    '',
    '## 平台适配要点',
    '- B 上架 → 供货价报核(平台掌握零售定价)',
    '',
    '## 平台特有红线',
    '- 全托管口径:供货价制,禁套零售佣金公式',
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
