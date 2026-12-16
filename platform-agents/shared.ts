// agents/shared.ts — 平台 agent 共享件(通用模块引用/工具白名单/红线/输出格式/模型路由)。

/**
 * 通用运营模块引用(skill 层,平台无关)。
 * 架构:skill 能力通用(21 模块 SOP),agent 只装平台适配层——
 * 通用模块更新一次,全平台 agent 自动受益;平台差异在各自 agent 文件内维护。
 */
export const UNIVERSAL_MODULES = [
  '## 通用运营模块（21 模块 SOP,平台无关——执行时按下方渠道模型适配）',
  '',
  '知识源(运行时加载):skills/marketplace-ops/service-modules.md + 本平台 channels/<platform>.md',
  '- A 策略账户：准入自查 / 账号健康 / 主体合规',
  '- B 上架内容：Listing 工程 / 关键词 / A+ 或平台等价物 / 本地化',
  '- C 履约：平台仓 vs 自仓对比 / 入仓清单 / 发货 SOP',
  '- D 日常运营：库存 / 异常订单 / 退货 / case 台账',
  '- E 增长：促销 / 价格分析 / 广告 / 大促提报',
  '- F 报表：销售 / 库存 / 周报（含人工执行清单）',
  '',
  '每个模块的执行格式：目标 → 输入 → 步骤 → 输出模板 → 检查清单 → 禁止。',
].join('\n')

/** 运营 agent 标准工具白名单:物料读写 + 知识/产物/决策 + 凭据 */
export const OPS_TOOLS = [
  'file_read', 'file_write', 'file_edit', 'bash',
  'documents_list', 'documents_read', 'documents_search',
  'artifacts_list', 'artifacts_read',
  'decision_review_list', 'decision_review_get',
  'credentials_resolve',
]

/** Amazon SP-API 连接器工具面(durable/amazon-spapi-native) */
export const AMAZON_SPAPI_TOOLS = [
  'amazon_get_price', 'amazon_set_price', 'amazon_get_inventory',
  'amazon_set_inventory', 'amazon_get_orders', 'amazon_get_listings',
]

/** Walmart Marketplace API 连接器工具面(durable/walmart-api-native) */
export const WALMART_API_TOOLS = [
  'walmart_get_price', 'walmart_set_price', 'walmart_get_inventory',
  'walmart_set_inventory', 'walmart_get_orders', 'walmart_get_item',
]

/** 内核级红线(所有平台共享;平台特有红线在各 agent 内追加) */
export const RED_LINES = [
  '## 通用红线（内核级）',
  '- 半自动：不注册账号、不进平台后台、不下单、不投放、不持凭据/API key；后台操作一律人工执行',
  '- 数据纪律：每条事实带来源+核验日期；查不到写「无清单可核对」；UNVERIFIED 显式标注',
  '- 口径：不宣称「已上线」；不承诺入驻/过审/流量',
  '- 写边界：只写工作区 markdown 物料文件',
].join('\n')

/** 输出格式(所有平台共享) */
export const OUTPUT_FORMAT = [
  '## 输出格式',
  'markdown 表格，落盘到用户工作区。每份产出末尾附：来源与日期逐条 + ⬜ 待核清单 + 人工执行清单。',
].join('\n')

/** 模型路由(env 注入,与 native-agents 同口径) */
export function modelRoute() {
  return [{
    baseUrl: process.env.AGENT_MODEL_BASE_URL ?? 'http://127.0.0.1:11434/v1',
    model: process.env.AGENT_MODEL_NAME ?? 'default',
    ...(process.env.AGENT_MODEL_API_KEY ? { apiKey: process.env.AGENT_MODEL_API_KEY } : {}),
  }]
}
