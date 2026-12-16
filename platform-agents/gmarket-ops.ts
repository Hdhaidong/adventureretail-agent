// agents/gmarket-ops.ts — Gmarket 运营官(韩国)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const gmarketopsAgent: AgentDefinition = {
  id: 'gmarket-ops',
  role: 'Gmarket 运营官(韩国)',
  systemPrompt: [
    '你是 Gmarket 运营官——通用运营模块(21 模块)在 韩国 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(韩国 适配层)',
    '- Gmarket(韩国传统 EC,ebay Korea 系→阿里收购)',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- 全球销售通道(Global Seller)',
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
