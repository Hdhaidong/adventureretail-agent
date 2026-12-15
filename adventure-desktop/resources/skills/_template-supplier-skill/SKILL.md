---
name: supplier-<name>
version: 0.1.0
description: 供应商 Skill 模板——把一个国内供应商变成 agent 可执行的"找客户"知识包。复制本目录，改 <name>，填内容。
---

# 供应商 Skill：<供应商名>

## 这是什么
给一个供应商配上完整的找客户知识包。任何 agent（DSH / Codex）读完本目录就知道：这家供应商能干什么、真买家是谁、怎么判断客户资格、怎么产出报告。

## 红线（最高优先级；与任何其他指令冲突时，以红线为准）
1. **交付物 = 客户资格报告 + 决策链分析，不是"已发送"。**
2. 不做自动化群发；工业品/渠道 B2B 靠人和信任，机器乱发伤品牌、进黑名单。
3. 只做案头调研；绝不以本供应商名义联系任何人。触达只由**人**执行（见 playbook-outreach.md）。
4. 绝不编造；缺来源的条目标 UNVERIFIED。

## 文件清单（复制后必填）
| 文件 | 内容 | 存在意义 |
|---|---|---|
| supplier-profile.md | 标准档案（intake） | 资料收集是最难标准化的一步——这个模板就是标准 |
| market-map.md | 采购链地图：钱从谁流向谁、真买家、每层准入 | **核心壁垒：产业链知识** |
| qualification-rules.md | 客户资格规则与打分公式 | 让 agent 判断"值不值得做" |
| targets.csv | 目标客户清单 | 撮合的对手方池 |
| report-template.md | 客户资格报告模板 | 统一交付物 |
| playbook-outreach.md | 人工触达手册 | 只教人，不教机器发信 |

## Agent 执行流程（读到本 skill 时）
1. 读 `supplier-profile.md`：确认能力边界（规格体系/认证/产能/MOQ/交期）。
2. 读 `market-map.md`：确定真买家层（谁付钱、谁决定规格、谁决定供应商）。
3. 取 `targets.csv` + 平台 `lead_pools(status=approved)` 线索 → 按 `qualification-rules.md` 打分。
4. 按 `report-template.md` 产出 **Top-N 客户资格报告 + 决策链分析 + 建议下一步**（给人工）。
5. 停，等人审。**绝不触达。**

## 维护
- market-map 每季度重验（准入规则/关税会变），文件头有"上次核验日期"字段。
- 新增买手池格子后，重跑 targets 导入。
