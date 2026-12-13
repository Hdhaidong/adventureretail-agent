# 渠道模块 · Target（美国）

> 数据状态：**部分底已回填（2026-12-13，官方页直连核验）**。底稿（ecom-ops-us，核验 2026-10-03）
> 提供 2026 大促节奏；本模块 2026-12-13 补入官方入驻口径与财报佐证。费率/审核周期等仍 ⬜——
> plus.target.com 为 JS 渲染单页应用，正文无法直接抓取；搜索引擎通道当日环境阻塞（见调研记录）。
> **禁止把记忆或传闻写进数据栏。**

## 准入自查表

| 项 | 内容 | 状态 |
|---|---|---|
| 模式 | **Target+ 3P marketplace（邀请制）**+ 1P vendor 体系并行。官方原文："Target Plus is currently an invite-only marketplace"，同时持续通过 direct brand and authorized reseller partnerships 引入新品 | ✅（2026-12-13 官方核验） |
| 入驻方式（3P） | 官方申请表单演进链：`targetteam.tfaforms.net/3` → `…/12` → **`https://plus.target.com/apply`**（当前入口；旧表单页面明确提示"用新表单提交"）。商家门户 plus.target.com（target.com 页脚 TargetPlus 链接） | ✅ 入口已核；申请后流程 ⬜ |
| 入驻方式（1P） | 卖商品给 Target：`corporate.target.com/about/products-services/suppliers/supplier-intake-form`（提交后由内部团队评估匹配度，含 Target Accelerators 项目）；服务/非零售商品：`target.gainfront.app` | ✅（2026-12-13 官方核验） |
| 主体资格 | 无公开清单可核对（申请表为 JS 表单，字段抓取不到）。1P 标准要求"EFT with Accounts Payable, required for **domestic-based vendors**"——间接提示 1P 面向美国本土主体；中国主体直接入驻 Target+ 的可行性 **UNVERIFIED** | ⚠️/⬜ |
| 费用 | 佣金/月租/其他：无清单可核对（官方公开页未列价目） | ⬜ |
| 认证与合规 | 1P 供应商标准（官方列名）：Rules of Use（partnersonline.com）、审计项目、Standards of Vendor Engagement、Product Safety & QA、Business Partner Code of Conduct、保险证明、EDI 收采购单、drop-shipping 资格评估。3P（Target+）卖家侧清单 ⬜ | ⚠️（1P 有清单，3P 待核） |
| 审核周期 | 无清单可核对 | ⬜ |
| 履约与退货 | 1P 有 drop-ship 资格评估条款；Target+ 卖家履约模式（自发货/平台仓、时效 SLA）无公开清单 | ⬜ |
| 上架 SOP | 属性模板、图片规范：无公开清单（plus.target.com 需登录态） | ⬜ |

## 代运营业务提示

- **邀请制 = 代运营的第一道门槛不在能力，在入场券。** 未获邀的供应商，本渠道只能交付「预研包」
  （按 `_channel-template.md` 转正标准：主体字段未全 ✅ → 不得对外接单运营）。
- 官方同时开放两条非邀请路径：1P supplier intake（把自己变成 Target 供货商）与
  Target Accelerators（品牌加速项目，supplier-intake-form 页明示）——可作为替代谈判路径，执行由人工。

## 上架 SOP（渠道特有）

⬜ 待回填（依赖 plus.target.com 卖家文档，需登录态或获邀后补）。

## 运营节奏

| 项 | 内容 | 状态 |
|---|---|---|
| 2026 大促 | **6/23–26**（与 Prime Day 同步，底稿 ecom-ops-us 2026-10-03 核验） | ✅ |
| 黑五/网一 | 2026-11-27 / 11-30（全平台同步，底稿核验）；黑五周销售活动 11-22 开始（官方新闻稿 2026-11-17） | ✅ |

## 渠道优先级（引用底稿结论）

底稿将 Target 列为北美观察位：**邀请制**使准入不确定性高于 Walmart/HD；但 Target+ 在官方财报中
被点名为非商品收入增长驱动（见下），平台投入意愿明确——建议列为「获邀即升级」的高潜渠道。

## 缺口（M2 待回填，逐条）

1. Target+ 佣金费率与收费结构 ⬜
2. 申请审核周期与拒绝/等待名单机制 ⬜
3. 3P 卖家类目限制与禁售清单 ⬜
4. 3P 履约模式与时效 SLA、退货口径 ⬜
5. 中国主体可否直接申请（申请表字段级证据）⬜
6. 上架属性模板与图片规范 ⬜

## 财报佐证（平台投入意愿）

Q3 2026（季度截至 2026-10-31，财报 2026-11-18 发布）：非商品销售 +19.3%，官方原文点名
"strong growth in … **the Target+ marketplace**" 为驱动之一；数字可比销售 +9.8%。
→ Target+ 是 Target 明确投入增长的官方战略资产（来源见调研记录 #1）。

## 调研过程记录

| 日期 | 通道 | 结果 |
|---|---|---|
| 2026-12-13 | target.com/partners | 404；页脚发现官方入口 TargetPlus → plus.target.com |
| 2026-12-13 | corporate.target.com suppliers 页 | ✅ 拿到邀请制官方口径 + Target Plus 申请表单链接 + 1P intake + 1P 标准清单 |
| 2026-12-13 | targetteam.tfaforms.net/3、/12 | 表单两代迁移链，最新指向 plus.target.com/apply |
| 2026-12-13 | plus.target.com（/, /faq, /apply, /sitemap.xml） | JS 渲染 SPA，正文全部为空壳——**费率等深层数据抓取阻塞** |
| 2026-12-13 | Q3 2026 财报稿（官方） | ✅ Target+ marketplace 点名为增长驱动；非商品销售 +19.3% |
| 2026-12-13 | web_search 插件（DeepSeek 端点） | ❌ 端点配置错误 fetch failed——**环境阻塞**，建议用户在插件设置中修 Search Base URL |
| 2026-12-13 | cn.bing.com（国内版/国际版）、Google News RSS、DuckDuckGo、archive.org、知乎、jsDelivr | ❌ 分别被本地化污染/安全过滤零结果/网络不可达/403/CDN 不可达 |

> 转正判定：按 `_channel-template.md` 标准，本渠道**未达「可对外接单」**，当前只可交付「预研包」。
