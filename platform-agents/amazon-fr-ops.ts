// agents/amazon-fr-ops.ts — Amazon.fr 运营官(法国)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const amazonfropsAgent: AgentDefinition = {
  id: 'amazon-fr-ops',
  role: 'Amazon.fr 运营官(法国)',
  systemPrompt: [
    '你是 Amazon.fr 运营官——通用运营模块(21 模块)在 法国 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(法国 适配层)',
    '- Amazon 法国站(FBA EU 网络内)',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- SP-API 同体系切 FR;EU VAT 注册门槛',
    '',
    '## 平台特有红线',
    '- 法国 VAT/EPR 包装法合规 ⬜',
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
