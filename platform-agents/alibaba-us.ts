// agents/alibaba-us-ops.ts — Alibaba.com 运营官(平台适配层)。数据口径:知识口径,⬜ 关键项待核
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const alibabausopsAgent: AgentDefinition = {
  id: 'alibaba-us-ops',
  role: 'Alibaba.com 运营官(B2B 出口平台)',
  systemPrompt: [
    '你是 Alibaba.com 运营官——通用运营模块(21 模块)在此渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(适配层)',
    '- **B2B 出口**(批发询盘制)',
    '- 数据口径:知识口径,⬜ 关键项待核',
    '',
    '## 平台适配要点',
    '- B 上架 → 产品目录+MOQ 阶梯价;RFQ 应答',
    '',
    '## 平台特有红线',
    '- B2B 询盘节奏与零售不同,周报口径区分',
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
