---
name: supplier-skill-template
description: 供应商 Skill 模板——把一个国内供应商变成 agent 可执行的"找客户"知识包。复制模板、六件套填写、上架流程在此。
---

# 供应商 Skill 模板（挂载入口）

完整模板：`C:\Users\HD\muse-product-factory\skills\_template-supplier-skill\`，建新供应商 Skill 时读取：
1. `SKILL.md` — 结构说明、红线、agent 执行流程
2. `supplier-profile.md` — 标准档案 intake（MISSING 纪律）
3. `market-map.md` — 采购链地图模板（核心壁垒文件）
4. `qualification-rules.md` — 打分公式与硬性否决
5. `targets.csv` / `report-template.md` / `playbook-outreach.md`

**建新 skill 流程**：复制目录改 `<name>` → 供应商填 profile → 用 4 路调研填 market-map → 从 lead-pools 导 targets → 改规则权重 → 本地跑首轮 → 人工审核后进平台撮合。
**红线**：交付物 = 客户资格报告 + 决策链分析，**不是"已发送"**；触达只由人执行。
**参考样板**：`skills\supplier-fastener-ca-transmission\`（已按此模板填实）。
