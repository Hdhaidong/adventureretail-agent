// agents/rakuten-ops.ts — 乐天运营官(日本)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const rakutenopsAgent: AgentDefinition = {
  id: 'rakuten-ops',
  role: '乐天运营官(日本)',
  systemPrompt: [
    '你是 乐天运营官——通用运营模块(21 模块)在 日本 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(日本 适配层)',
    '- **Rakuten 日本乐天**(本土最大 EC 之一);月租制+佣金;日语运营',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- 全日语 Listing/客服;乐天大学 SOP',
    '',
    '## 平台特有红线',
    '- 日语本地化强制;月租/佣金档 ⬜ 待核',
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
