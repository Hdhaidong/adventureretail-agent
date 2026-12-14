# target-ops · M2/M3 数据供给工具选型建议（2026-12-14）

> **性质**：选型建议物料（agent 产出，注册/授权/采购全部人工执行）。
> **数据纪律**：已核项带来源+核验日期；未核项显式 UNVERIFIED；本文不含任何平台费率数字
> （Target+ 佣金 ⬜ 禁报价红线不受本选型影响）。
> **结论先行**：获邀前 = 人工 SOP（零成本、零凭据风险）；获邀后 = 卖家门户原生工具优先（⬜ 待核），
> Shopify 商家走 Marketplace Connect（已核支持 Target+）。

## 一、M3 价格追踪（卖家侧）

| 选项 | 定位 | 已核事实 | 来源 / 核验日期 | 判定 |
|---|---|---|---|---|
| 人工 SOP（`skills/target-ops/templates/modules.md` §M3） | 周更监控表 + 预警规则，人工导出 | 模板 v1 已在包内 | 包内 2026-12-13 | **获邀前默认** |
| Shopify Marketplace Connect（原 Codisto，Shopify 官方出品） | listing/订单/库存/物流追踪同步 | 应用页明示 "Free to install. Additional charges may apply."；Works with: Amazon / eBay / **Target Plus** / Walmart；功能含商品同步、订单同步、库存同步、tracking sync、bulk upload | apps.shopify.com/marketplace-connect | ✅ 2026-12-14 | **获邀后首选集成**（前提：供应商已在用 Shopify） |
| ChannelEngine | 企业级渠道管理（官网宣称 1300+ 渠道） | 官网口号可核；**Target+ 是否在支持列表未核**（列表页正文抓取截断） | channelengine.com/en/marketplaces | ⚠️ UNVERIFIED——暂不入选，获邀后复核 |
| Target+ 卖家门户原生工具 | 平台自带费率/价格/流量数据 | 无公开清单可核对（plus.target.com SPA 空壳） | channels/target.md | ⬜ 2026-12-14 | 获邀后**第一优先**核实 |

## 二、M2 需求信号

| 选项 | 定位 | 依据 | 核验日期 | 判定 |
|---|---|---|---|---|
| target.com 站内评论 VOC 人工抽样 | 评论量/星级/差评主题（类目页人工浏览） | M2 模板「人工抽样」栏已内置 | 包内 2026-12-13 | **获邀前默认** |
| Google Trends（美国区） | 免费、公开可访问的趋势信号，供 M2 简报「需求信号」栏引用 | 公开工具，无账号要求 | 2026-12-14（人工执行项） | 人工执行项 |
| Target 卖家门户经营数据（流量/转化） | 官方数据 | 第三方佐证：门户数据能力弱于 Amazon/Walmart，流量/转化数据对卖家不可见或受限（Modern Retail 2025-03-24 转述 Spreetail CMO，⚠️） | channels/target.md | ⚠️ 2026-12-14 | 获邀后预期有限，站外信号补位 |

## 三、红线与边界（本文自带）

1. agent 不持凭据、不接 API key、不注册任何账号——工具注册/授权/付费全部人工执行。
2. 本文不构成采购建议；工具方费率均未核（Marketplace Connect 仅核到「免费安装+可能附加费」原文），
   **禁止据此对外报价**。
3. 平台侧数据缺口（佣金/审核周期/类目清单/卖家侧 SLA）维持 ⬜，以 `channels/target.md` 缺口清单为准。
4. 每次引用本文前先复核来源页（应用商店条目与官网列表可能随时变更）。
