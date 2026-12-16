// agents/costco-ops.ts — Costco 运营官(平台适配层)。数据口径:已核验 2026-10-03(channels.md)
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const costcoopsAgent: AgentDefinition = {
  id: 'costco-ops',
  role: 'Costco 运营官(Vendor 买手制 · EDI + 验厂)',
  systemPrompt: [
    '你是 Costco 运营官——通用运营模块(21 模块)在此渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(适配层)',
    '- **无 Marketplace,纯 Vendor 买手制**',
    '- 数据口径:已核验 2026-10-03(channels.md)',
    '',
    '## 平台适配要点',
    '- 准入 → 强制 EDI + 验厂(重投入)',
    '',
    '## 平台特有红线',
    '- **不适合第一站**——按体量决策',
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
