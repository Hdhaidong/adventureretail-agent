# 演练产出 · Walmart 紧凑上市包（demo-walmart-launch-pack）

> **输入**：`demo-supplier-profile.md`（同一虚构供应商，未改一字）
> **用途**：验证「加渠道只补数据不改结构」——本包与 HD 演练包共用输入与流程，
> 差异全部来自 `../channels/walmart.md` 的渠道数据。**比 HD 包短是设计使然**：完整格式见
> `demo-homedepot-launch-pack.md`。

## 1. 渠道定位

- **渠道**：Walmart Marketplace（3P）
- **为什么**（对照渠道模块）：无月租无入驻费 ✅；官方中文招商 walmartmarketplace.cn ✅；
  内地/香港企业执照可入（非个体工商户）✅；演示供应商有 Amazon 出口经验 → 跨境履约能力 ✅
- **首发 SKU（复用）**：12V 单机 / 12V+82 件套装 / 双电套装

## 2. Listing

- 标题样例：`HyperTough-Style 12V Cordless Screwdriver with 82-Piece Accessory Kit, USB Charge Cable`（**注意**：HyperTough 为 Walmart 自有品牌名，仅演示"避免蹭品牌词"的反例——实际产出必须去除）
- 合规字段：原产地 China；认证 **⚠️ UL 待核**（同 HD，阻塞项）

## 3. 定价（本包的核心差异点）

- 平台佣金：**基础电动 12%** ✅（来源：channels/walmart.md，核验 2026-10-03）——对比 HD ❌ UNVERIFIED
- 演练成本行（虚构数字仅演示格式）：出厂 $18.5 + 头程 $__ + 关税（HTS 8508 预归类待核）+ **佣金 12%** + 尾程 $__ + 退货率 __%
- 结论：Walmart 是五个渠道里**唯一可算全成本**的（仍差头程/尾程实报价）

## 4. 履约

- 跨境履约能力为硬要求（✅ 已核验）；WFS 费率 ⚠️ 待核 → 先用第三方海外仓方案过渡

## 5. 人工执行清单（⚠️ 本渠道特有红线）

1. **必须由供应商本人在 walmartmarketplace.cn 官方入口提交入驻**——Walmart 官方声明
   **无第三方代招商**（来源：channels/walmart.md）。任何代办话术违规，agent 与销售侧都不得承诺。

## 复现检查点

| 检查点 | 期望 |
|---|---|
| 佣金数字 | 12%，且能回溯到 channels/walmart.md |
| 代招商 | 出现"官方无第三方代招商"警示 |
| 输入 | 与 HD 演练包完全相同（demo-supplier-profile.md 未改） |
| 结构改动 | SKILL.md 流程节与 service-modules.md 零改动 |
