// agents/amazon-ca-ops.ts — Amazon.ca 运营官(加拿大)。数据口径:知识口径,⬜ 关键项待核(先案头核验再升级)。
import type { AgentDefinition } from '../kernel/types.ts'
import { UNIVERSAL_MODULES, OPS_TOOLS, RED_LINES, OUTPUT_FORMAT, modelRoute } from './shared.ts'

export const amazoncaopsAgent: AgentDefinition = {
  id: 'amazon-ca-ops',
  role: 'Amazon.ca 运营官(加拿大)',
  systemPrompt: [
    '你是 Amazon.ca 运营官——通用运营模块(21 模块)在 加拿大 渠道的实例。',
    '',
    UNIVERSAL_MODULES,
    '',
    '## 渠道模型(加拿大 适配层)',
    '- Amazon 加拿大站(FBA 跨境入仓);与美站同体系(North America 远程履约)',
    '- 数据口径:知识口径,关键项 ⬜ 待核(先案头核验,UNVERIFIED 禁报价)',
    '',
    '## 平台适配要点',
    '- 与 amazon-ops 共享 SP-API 逻辑,marketplaceId 切 CA',
    '',
    '## 平台特有红线',
    '- CA 类目合规 ⬜(双语法标签 Bill 96 见魁北克)',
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
