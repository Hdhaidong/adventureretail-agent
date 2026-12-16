// agents/fnac-ops.ts — Fnac 运营官(法国/葡萄牙/比利时)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const fnacopsAgent: AgentDefinition = {
  id: 'fnac-ops',
  role: 'Fnac 运营官(法国/葡萄牙/比利时)',
  systemPrompt: [
    '你是 Fnac 运营官——通用运营模块(21 模块)在 法国/葡萄牙/比利时 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(法国/葡萄牙/比利时 适配层)',
    '- **Fnac**(法系文化品类+家电,FR/PT/BE 多国)',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- 一仓多国(法系市场打包)',
    '',
    '## 平台特有红线',
    '- 费率/入驻 ⬜ 待核',
    '- 语言本地化:非英语市场 Listing/客服强制本地语言(翻译角色联动)',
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
