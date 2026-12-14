---
name: marketplace-ops
description: 市场代运营能力基座（半自动）——按渠道模块执行准入自查→上市包→运营 SOP。渠道模块：Home Depot、Walmart、Wayfair、Target、Macy's（数据完成度见渠道现状表）。agent 只产出方案/SOP/物料/数据表，账号操作由人工执行。
---

# Marketplace Ops · 能力基座（挂载入口）

事实源：`C:\Users\HD\adventure-retail\skills\marketplace-ops\`，执行时读取（DSH 挂载副本 base 在 `.dsh\skills\marketplace-ops\`，相对路径会解析错，故一律用绝对路径）：
1. `C:\Users\HD\adventure-retail\skills\marketplace-ops\SKILL.md` — 事实源版执行流程与红线
2. `C:\Users\HD\adventure-retail\skills\marketplace-ops\service-modules.md` — 11 项职能模块与对应角色
3. `C:\Users\HD\adventure-retail\skills\marketplace-ops\channels\` — 渠道模块（home-depot / walmart / wayfair / target / macys，及 _channel-template.md 新渠道模板）

## 流程

1. 读供应商档案（目前唯一真包：`supplier-fastener-ca-transmission` 的 supplier-profile，仍为空占位——为空则先停下向用户要输入）。
2. 读目标渠道模块，跑**准入自查**：主体资格 / 认证 / 费用 / 审核周期 / 仓配，逐项标 ✅/⚠️/❌。
3. 产出**上市包**：复用 `C:\Users\HD\muse-product-factory\skills\ecom-ops\_shared\launch-pack-template.md`，渠道特有字段从渠道模块取。
4. 产出**运营包**：周报 SOP（复用 `_shared/ops-checklist.md`）+ 渠道运营节奏日历。

## 红线

- **半自动**：agent 不注册账号、不进后台、不下单、不投放、不持凭据/API key；以上全部人工执行。
- **数据纪律**：每条事实带来源与核验日期；查不到写「无清单可核对」；UNVERIFIED 显式标注，禁止当结论输出。
- **口径纪律**：本包状态以 `adventure-retail` 主索引台账为准；未转正前对外说「骨架/已挂载」，不说「已上线」。

## 渠道模块现状（2026-12-12，第二批次后）

| 渠道 | 数据状态 |
|---|---|
| home-depot | 有底（2026-10-03 核验），费率 UNVERIFIED 待核 |
| walmart | 有底（2026-10-03 核验）：无月租、佣金分档、官方中文招商；WFS 待核；**官方声明无第三方代招商** |
| wayfair | 有底（2026-10-03 核验）：dropship、批发价口径、CastleGate；大促日历待核 |
| target | 部分底（仅 2026 大促节奏已核验），准入/费率全待核 |
| macys | stub，全字段待回填（环境阻塞，见模块内调研记录） |

> 新增渠道：复制 `channels/_channel-template.md`，只补数据不改结构——本次 Walmart/Wayfair/Target
> 三个模块的加入未改动本文件流程节与 service-modules.md，即「可插拔」的实证。
