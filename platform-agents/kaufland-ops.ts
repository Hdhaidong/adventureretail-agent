// agents/kaufland-ops.ts — Kaufland.de 运营官(德国)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const kauflandopsAgent: AgentDefinition = {
  id: 'kaufland-ops',
  role: 'Kaufland.de 运营官(德国)',
  systemPrompt: [
    '你是 Kaufland.de 运营官——通用运营模块(21 模块)在 德国 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(德国 适配层)',
    '- **Kaufland Global Marketplace**( actively 招国际卖家)',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- 开放跨境入驻;佣金分档',
    '',
    '## 平台特有红线',
    '- 费率 ⬜ 待核',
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
