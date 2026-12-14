# 开发方案书 · 市场代运营能力基座（marketplace-ops）

**日期**：2026-12-12　**作者**：lead（DSH 主 agent）　**状态**：v0.1（骨架已落地，数据待回填）
**对标**：RETAILTANTRA（见 `research/retailtantra-benchmark-2026-12-12.md`）

---

## 一、一句话定义

在 Adventure Retail agent 基座（DSH 路线，现有 7 个可运行 skill）上，新增一个**可插拔多渠道**的
市场代运营能力包 `marketplace-ops`：每个渠道是一个数据模块，每类服务是一个职能模块；
agent 产出 SOP、listing 物料与数据表，**账号操作由人工执行**（半自动红线）。

## 二、对标结论 → 产品化形状

RetailTantra 的可复用形状不是它的服务清单，而是它的**目录结构**：

> 渠道 SKU（Sell on X）× 职能 SKU（listing/广告/客服/工具集成）= 对外可卖、对内可执行的矩阵。

它商品页只有营销标题、无价格无交付明细。**差异化机会**：我们的每个渠道模块带
来源 URL、核验日期、UNVERIFIED 显式标注——这是 `ecom-ops-*` 已验证的数据纪律。

## 三、能力矩阵（渠道 × 职能）

**首发渠道模块（2 个）**：

| 渠道模块 | 现状 | 数据缺口 |
|---|---|---|
| `channels/home-depot.md` | 复用 ecom-ops-us 数据行（2026-10-03 核验） | 费用各源冲突 UNVERIFIED 待核 |
| `channels/macys.md` | 空白 stub | 全部字段待案头回填 |

**职能模块（11 项服务 → 3 阶段，对应 20 角色中的存量）**：

| 阶段 | 服务项（用户清单原文） | 对应角色 | 载体状态 |
|---|---|---|---|
| 入驻期 | Tailored marketplace strategies | 市场调研员 / 选品分析师 | 已定义 |
| 入驻期 | Account management | 运营总监 | 已定义 |
| 上架期 | Product listing | Listing 工程师 + 图片设计师 | 已定义 |
| 上架期 | Product optimisation and localisation | Listing 工程师（+本地化翻译 SOON） | 已定义 |
| 上架期 | IT integration | **无对应角色 → 新缺口** | 缺 |
| 运营期 | Store management | 上架专员 + 运营总监 | 已定义 |
| 运营期 | Local logistics and returns | 打单专员 | 已定义 |
| 运营期 | Customer service | 客服专员 | 已定义 |
| 运营期 | Reporting and analysis | 数据分析师（SOON）→ 周报 SOP 顶替 | 部分 |
| 运营期 | Competitive pricing analysis | 竞品监控哨兵 | 已定义 |
| 运营期 | Promotion and advertising | 广告优化师 | 已定义 |

> 两个结构性缺口：**IT integration**（无角色）与 **Reporting**（角色 SOON，暂用
> ecom-ops `_shared/ops-checklist.md` 周报 SOP 顶替）。

## 四、架构

```
adventure-retail/skills/marketplace-ops/     ← 唯一事实源（平台无关）
├─ SKILL.md                ← 执行流程 + 红线（渠道无关）
├─ service-modules.md      ← 职能模块契约（上表落地）
└─ channels/
   ├─ home-depot.md        ← 渠道模块（字段契约见下）
   └─ macys.md             ← 渠道模块（stub）

adventure-retail/routes/dsh/mount.md        ← 适配层说明
C:\Users\HD\.dsh\skills\marketplace-ops\SKILL.md  ← DSH 挂载入口（指向事实源）
```

**渠道模块字段契约**（每个 channels/*.md 必填，缺什么标什么）：
入驻方式与入口 URL ｜ 主体资格 ｜ 费用（月租/佣金/其他）｜ 认证与合规 ｜ 审核周期 ｜
仓配与退货 ｜ 运营节奏 ｜ 上架 SOP（渠道特有步骤）｜ 数据状态行（来源 + 核验日期 + 缺口）

**执行流程**（SKILL.md 主体）：读供应商档案 → 渠道模块准入自查 → 产出上市包
（复用 `muse-product-factory/.../_shared/launch-pack-template.md`）→ 交付运营 SOP 与周报草稿。

## 五、半自动红线（本能力包的边界）

- **agent 产出**：方案、SOP、listing 物料、数据表、周报草稿、准入自查表。
- **人工执行**：账号注册、后台操作、下单改价、广告投放点击、与平台/客户的沟通。
- **agent 不持有**：账号凭据、支付工具、平台 API key。
- 与现有 `ecom-ops-*` 红线兼容（只产出方案，不代运营），对外口径为「agent 辅助代运营」。

## 六、交付计划

| 阶段 | 内容 | 状态 |
|---|---|---|
| M1 | monorepo 骨架 + 方案书 + 2 渠道模块（HD 有数据 / Macy's stub）+ DSH 挂载 + 台账登记 | ✅ 2026-12-12 完成（挂载经 skill 工具实测） |
| M2 | Macy's 渠道案头调研回填；HD 费率 UNVERIFIED 核实；RetailTantra 两商品价格/明细补抓 | ⚠️ **部分阻塞**：本会话搜索通道全不可用（web_search 接口未配置 / DuckDuckGo 不可达 / Bing CN 稀释）+ marketplace.macys.com、marketplace.homedepot.com 从当前出口不可达 + 本地 TLS 故障（schannel SEC_E_NO_CREDENTIALS）。尝试记录见两个 channels/*.md 的「调研过程记录」。解除需用户修复 web_search endpoint 或换出口。 |
| M3 | 端到端验收样例 → 台账转「已可运行」 | ✅ 2026-12-12 以**演练样例**完成（虚构供应商档案 → HD 上市包，带复现检查点）；真实供应商样例待 supplier-profile intake（台账缺口 #1） |
| M4 | PI 路线适配层；渠道扩展；挂载同步机制 | ◐ 2026-12-12 第二批：Walmart/Wayfair/Target 渠道模块 ✅（未改流程与职能模块，可插拔实证 + Walmart 紧凑演练包）；PI 适配层文档 ✅（**未实测**，机制待验证清单已列）；DSH 挂载同步机制 ✅（write 工具镜像 + sync.ps1 哈希校验；shell 写 .dsh 被沙箱拒绝的实测结论已入档）；渠道字段契约模板 ✅（_channel-template.md） |

## 七、待用户拍板

1. 私仓何时建（M1 骨架已按可搬迁布局组织，建仓即整体迁入）。
2. IT integration 缺口：立项新角色，还是外包给工具 SKU（Sellbrite/SureDone 类）？
3. Macy's 调研优先级 vs HD 费率核实优先级。
