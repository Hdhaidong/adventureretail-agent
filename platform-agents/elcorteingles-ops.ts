// agents/elcorteingles-ops.ts — El Corte Inglés 运营官(西班牙)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const elcorteinglesopsAgent: AgentDefinition = {
  id: 'elcorteingles-ops',
  role: 'El Corte Inglés 运营官(西班牙)',
  systemPrompt: [
    '你是 El Corte Inglés 运营官——通用运营模块(21 模块)在 西班牙 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(西班牙 适配层)',
    '- **El Corte Inglés**(西班牙最大百货集团,有 marketplace)',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- 准入条款 ⬜',
    '',
    '## 平台特有红线',
    '- 费率/西语运营 ⬜',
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
