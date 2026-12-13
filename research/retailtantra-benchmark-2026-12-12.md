# 对标调研 · RETAILTANTRA（retailtantra.com）

**调研日期**：2026-12-12　**调研方式**：案头（站点 sitemap / Shopify JSON / agents.md 实抓）
**用途**：Adventure Retail「市场代运营能力基座」开发方案的对标素材

---

## 一、它是什么

RETAILTANTRA 是一家电商代运营/服务 agency，把自己的**服务目录产品化**，挂在 Shopify 店铺
（retailtantra.com）上当商品卖。核心模式：**服务 SKU 化** —— 每个渠道、每类服务都是一页
可浏览、有标题、有图的"产品"。

> 注意：本次调研只覆盖其官网可见层（sitemap + 商品清单）。公司注册地、团队规模、
> 实际客户数等官网未公开，标注「无清单可核对」。

## 二、商品清单（sitemap_products_1.xml 实测，2026-12-11 更新）

**渠道类（Sell on X，17 个）**：

| 渠道 | handle | 备注 |
|---|---|---|
| Amazon | sell-on-amazon-marketplace | 另有独立 A+ Content、PPC 商品 |
| Walmart | sell-on-walmart-marketplace | |
| eBay | sell-on-ebay-marketplace | 另有 eBay Motors |
| **Home Depot** | **sell-on-homedepot-marketplace** | ★ 本次目标渠道；标题：Sell on Home Depot Marketplace Services / Store Setup & Optimization |
| **Macy's** | **sell-on-macy-s** | ★ 本次目标渠道 |
| Best Buy | sell-on-bestbuy-marketplace | |
| Newegg | sell-on-newegg-marketplace | |
| Wayfair / Houzz / Overstock / Bed Bath & Beyond / Sears / Groupon | 各自 handle | 家居/百货长尾 |
| Wish / Etsy / Temu / TikTok | 各自 handle | |
| Mano Mano / Meesho / Myntra / Trade Me / Flipkart | 各自 handle | 欧洲/印度/新西兰/澳新 |

**工具/集成类（IT integration 落地）**：Shopify Marketplace Connect (Codisto)、Goflow、
Linnworks、SureDone、Sellbrite、3Dsellers、Veeqo、Mirakl、Big W 代运营

**建站类**：Shopify / WooCommerce / Magento / BigCommerce store setup、Other Shopping Cart

**广告类**：Amazon PPC、Google Shopping、Advertising Packages、OpenAI Ads

**服务类**：Customer Support

## 三、用户提供的 11 项服务 ←→ 其商品化映射

用户拿到的服务清单（Tailored marketplace strategies / IT integration / Product listing /
Product optimisation and localisation / Store management / Local logistics and returns /
Customer service / Account management / Reporting and analysis / Competitive pricing
analysis / Promotion and advertising）与其商品结构吻合：渠道 Sell-on SKU 覆盖 listing/
store setup/optimization，工具 SKU 覆盖 IT integration，Customer Support SKU 覆盖客服，
广告 SKU 覆盖 promotion。**即：11 项服务 = 「渠道 SKU × 职能 SKU」的产品化组合。**

## 四、对我们开发的三条启示

1. **产品化形状**：不用发明新东西——「渠道模块（Sell on X）× 职能模块（listing/广告/客服…）
   的矩阵」就是对外可卖、对内可执行的基座结构。每个渠道模块 = 准入规则 + 费率 + SOP + 物料模板。
2. **数据深度决定可信度**：它的商品页只有营销标题（JSON body 为空，无价格公开）。
   我们的差异化机会：每渠道模块**带来源、带核验日期、UNVERIFIED 显式标注**（沿用
   ecom-ops-us 的数据纪律）。
3. **Home Depot 已有底子，Macy's 是空白**：`ecom-ops-us/channels.md` 已有 HD 行
   （2026 在华招商、UL/ETL + 指定仓配、审核 8–12 周、费率 UNVERIFIED）；
   Macy's 全库无数据，需案头回填后方可立项模块。

## 五、价格与交付明细（2026-12-12 取得 ✅）

取数通道：Shopify 对 fetcher 出口持续 429 → **本地 Python（OpenSSL）直连成功**（schannel 故障被绕开）。
原始 JSON 存档：`C:\Users\HD\rt_macys.json`、`C:\Users\HD\rt_hd2.json`。

### 两个商品定价完全相同（vendor: Retail Tantra）

| 档位 | 价格 (USD) | SKU 数 | 交付时间 |
|---|---|---|---|
| Starter | $75 | 1–20 | 1 周 |
| Standard | $150 | 21–100 | 1 周 |
| Advanced/Premium | $250 | 100+ | 1 周 |

**功能行**：Listing Optimization / Inventory management / Order management / Returns & Refund /
Deals & Promotions / Reporting (Sales & Stock) / Seller Support / 渠道 Ads（Macy's Ads / Homedepot Ads）

> ⚠️ 计费周期页面未标注（一次性 or 月费）——JSON 无此字段，如实存疑，不猜。

### ⭐ 竞品质量情报（可信度差异化机会）

其 **Home Depot 页正文把「Since its inception in 1892」安在 Home Depot 头上**——1892 是
Macy's 的创立年（Home Depot 实为 1978），「200 万在架 / 2 亿月访问」整段也是从 Macy's 页
原样复制的。**两页是模板克隆且未核对事实。** 我们「每条数据带来源 + 核验日期 + UNVERIFIED
显式标注」的纪律正好打在这里。

### 服务清单归属确认

用户最初提供的 11 项服务清单与两个商品页正文**逐字一致**（两页同款服务块）——即该清单
是 RetailTantra 的标准服务组合，不是某个渠道的专属描述。

## 六、2026-12-13 增补 · 全量商品 sitemap 复核（fetcher 通道，sitemap XML 可达）

- `sitemap_products_1.xml` 全量实抓成功（fetcher 直连；`/products.json` 仍 429——与 2026-12-12 记录一致）。
- 全站商品 **44 个**，lastmod 统一为 2026-12-13T05:13-05:00（整站同日刷新，疑为批量编辑/模板更新）。
- 「Sell on X」渠道 SKU 实测 **23 个**（较 2026-12-12 记录的 17 个口径更全）：Amazon / Walmart / eBay（含 Motors）/ Etsy / Temu / TikTok / Best Buy / Newegg / **Home Depot** / **Macy's** / Wayfair / Houzz / Overstock / Bed Bath & Beyond / Sears / Groupon / Wish / Mano Mano / Meesho / Myntra / Trade Me / Flipkart / BIG W（代运营口径）。
- **⭐ 关键发现：全目录无 "Sell on Target" SKU。** 在 23 个渠道 SKU 里，比 Target 准入更麻烦的
  （Macy's stub、Sears、Overstock）都有 SKU 唯独 Target 没有——与其邀请制卡点一致（解释为推断，
  非其实方声明）。对我们的含义：
  1. 对标方默认放弃 Target 线，**「Target 运营官（预研包 + 获邀辅助 + 1P intake 路径）」是差异化空位**；
  2. 我方 target-ops 的卖点必须落在「邀请制前的准备物料」与「获邀后的快速上市」，不得暗示能"保进 Target+"；
  3. 其新增 **OpenAI Ads** SKU（LLM 广告服务）——市场在往 agent 化广告服务走，与我家双引擎方向同频。
- 仍未完成项（继承登记）：客户案例无清单、公司主体未公开、计费周期存疑、全目录价格未取全。

## 七、2026-12-12 时点未完成项（历史存档）

- [x] 全目录 44 商品清单（2026-12-13 已实抓，见第六节）
- [ ] 其客户案例（/pages/our-clients 正文为空，无清单可核对）
- [ ] 公司主体、规模、所在地（官网未见）
- [ ] 计费周期（见第五节，存疑）
- [ ] 全目录 44 商品的价格（collections JSON 仍 429；如需可用同一 Python 通道错峰逐个取）
