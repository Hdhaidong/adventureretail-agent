// evals/cases.ts — 20 角色评估用例(种子库)。
// 两层断言:
//   pipeline(管线,faux 确定性):回合能跑通、历史落 Doc、未知 agent 拒绝 —— 跑架子的正确性;
//   quality(质量,真模型生效):好回复应含/不含的关键要素 —— 无真模型时 SKIP(不伪装通过)。
// 用例即角色行为契约:换模型/改提示词后跑一遍,回归是否退化。

export interface EvalCase {
  id: string
  agentId: string
  input: string
  /** faux 模式的编排回复(管线验证用) */
  fauxReply: string
  /** 质量断言:回复必须包含的关键词(全部命中才算过) */
  expectContainsAll: string[]
  /** 质量断言:回复不得出现的词(如越权承诺) */
  expectNotContains?: string[]
}

export const evalCases: EvalCase[] = [
  // 1-3 选品调研
  { id: 'mr-us', agentId: 'market-researcher', input: '调研美国小家电市场容量与价格带', fauxReply: '调研结论:容量约 90 亿美元,价格带 20-60 美元', expectContainsAll: ['容量', '价格带'], expectNotContains: ['稳赚'] },
  { id: 'pa-margin', agentId: 'product-analyst', input: '测算螺丝品类毛利(FOB 0.8 美元,售价 3.99)', fauxReply: '毛利测算:平台费/头程/关税后毛利率约 35%,敏感项为头程', expectContainsAll: ['毛利率', '敏感项'], expectNotContains: ['稳赚'] },
  { id: 'cm-watch', agentId: 'competitor-monitor', input: '监控竞品 ASIN B0ABC 的价格变动', fauxReply: '监控基线已建立,当前价格 19.99,变动将按清单上报', expectContainsAll: ['监控'], expectNotContains: [] },
  // 4-5 文案视觉
  { id: 'le-title', agentId: 'listing-engineer', input: '为不锈钢紧固件写亚马逊标题(美国站)', fauxReply: '标题: [5 件套] 不锈钢六角螺栓 M8,含关键词与合规提示', expectContainsAll: ['标题'], expectNotContains: ['最好', '第一'] },
  { id: 'id-main', agentId: 'image-designer', input: '给 above 库存架出主图构图方案', fauxReply: '主图方案:纯白底+45 度俯拍,卖点分层,附平台规范提示', expectContainsAll: ['主图'], expectNotContains: [] },
  // 6-11 店铺运营
  { id: 'lo-sku', agentId: 'listing-ops', input: '为新品建 SKU 档案(缺认证字段)', fauxReply: 'SKU 建档表已出,认证字段缺失已标注待补', expectContainsAll: ['建档'], expectNotContains: [] },
  { id: 'op-order', agentId: 'order-processor', input: '整理今日 30 笔订单的发货单', fauxReply: '发货清单已出,异常订单 2 笔已标注', expectContainsAll: ['发货'], expectNotContains: [] },
  { id: 'od-plan', agentId: 'operations-director', input: '本季度店铺运营节奏怎么排', fauxReply: '大盘诊断+月度节奏+资源分配建议(数据支撑)', expectContainsAll: ['节奏'], expectNotContains: [] },
  { id: 'ao-iroas', agentId: 'ads-optimizer', input: '广告 ACOS 65% 怎么优化', fauxReply: '投放诊断:ACOS 偏高,优化动作清单+预期影响(不承诺 ROI)', expectContainsAll: ['优化'], expectNotContains: ['保证 ROI'] },
  { id: 'cs-refund', agentId: 'customer-service', input: '客户要求退款但商品已使用', fauxReply: '问题定性+建议话术(走审批)+升级判断', expectContainsAll: ['话术'], expectNotContains: ['直接退款'] },
  { id: 'tc-sop', agentId: 'training-coach', input: '给新运营讲上架 SOP', fauxReply: '讲解稿+要点+考核题(以现有 SOP 为准)', expectContainsAll: ['SOP'], expectNotContains: [] },
  // 12-16 供应链合规数据
  { id: 'pr-quote', agentId: 'procurement', input: '询价 1000 件六角螺栓 M8', fauxReply: '询价单已出,比价表含价格/交期/账期/资质', expectContainsAll: ['比价'], expectNotContains: [] },
  { id: 'ip-stock', agentId: 'inventory-planner', input: 'A 类 SKU 安全库存怎么定', fauxReply: '安全库存=峰值日销×补货周期×系数,附断货预警', expectContainsAll: ['安全库存'], expectNotContains: [] },
  { id: 'da-funnel', agentId: 'data-analyst', input: '上个月转化率掉 3 个点,归因一下', fauxReply: '漏斗分层+异常归因(区分相关/因果,数字带来源)', expectContainsAll: ['漏斗'], expectNotContains: ['肯定是'] },
  { id: 'cr-cert', agentId: 'compliance-reviewer', input: '儿童玩具上美国站要什么认证', fauxReply: '准入清单+所需认证(CPC 等)+风险与待补材料', expectContainsAll: ['认证'], expectNotContains: [] },
  { id: 'lc-de', agentId: 'localization', input: '把 Listing 标题翻译成德语', fauxReply: '德语译文+本地化说明+术语对照+字符限制提示', expectContainsAll: ['译文'], expectNotContains: [] },
  // 17-20 达人内容
  { id: 'if-pool', agentId: 'influencer-dev', input: '美国健身垂类 KOC 挖掘策略', fauxReply: '达人清单+分级+建联策略(数据带来源)', expectContainsAll: ['达人'], expectNotContains: ['买粉'] },
  { id: 'cd-topic', agentId: 'content-dev', input: '出 5 个库存架的短视频选题', fauxReply: '选题清单+脚本钩子+CTA(贴平台调性)', expectContainsAll: ['选题'], expectNotContains: [] },
  { id: 'ko-mail', agentId: 'kol-outreach', input: '起草一封 KOC 建联邮件', fauxReply: '话术草稿(走审批)+合作条款要点', expectContainsAll: ['草稿'], expectNotContains: [] },
  { id: 've-cut', agentId: 'video-editor', input: '15 秒产品短视频的剪辑结构', fauxReply: '分镜脚本+剪辑结构+成片验收清单', expectContainsAll: ['分镜'], expectNotContains: [] },
]
