// agents/ebay-au-ops.ts — eBay.au 运营官(澳洲)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const ebayauopsAgent: AgentDefinition = {
  id: 'ebay-au-ops',
  role: 'eBay.au 运营官(澳洲)',
  systemPrompt: [
    '你是 eBay.au 运营官——通用运营模块(21 模块)在 澳洲 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(澳洲 适配层)',
    '- eBay 澳洲站(长尾/汽配强)',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- 与 ebay-ops 同策略,本地竞品少',
    '',
    '## 平台特有红线',
    '- 佣金 ⬜ 精确值待核',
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
