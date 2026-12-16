// agents/amazon-nl-ops.ts — Amazon.nl 运营官(荷兰)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const amazonnlopsAgent: AgentDefinition = {
  id: 'amazon-nl-ops',
  role: 'Amazon.nl 运营官(荷兰)',
  systemPrompt: [
    '你是 Amazon.nl 运营官——通用运营模块(21 模块)在 荷兰 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(荷兰 适配层)',
    '- Amazon 荷兰站',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- 与 amazon-de 联动(EU 网络)',
    '',
    '## 平台特有红线',
    '- NL VAT ⬜',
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
