// agents/cdiscount-ops.ts — Cdiscount 运营官(法国)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const cdiscountopsAgent: AgentDefinition = {
  id: 'cdiscount-ops',
  role: 'Cdiscount 运营官(法国)',
  systemPrompt: [
    '你是 Cdiscount 运营官——通用运营模块(21 模块)在 法国 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(法国 适配层)',
    '- **Cdiscount**(法国本土第二大,开放跨境)',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- 入驻对中国卖家相对友好 ⬜',
    '',
    '## 平台特有红线',
    '- 费率/佣金 ⬜ 待核',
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
