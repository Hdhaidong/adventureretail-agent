---
name: supplier-fastener-ca-transmission
version: 0.2.0
description: 螺丝供应商（输电塔螺栓 ASTM A394）× 美国/加州输电市场试点 Skill。四路调研已回填：真买家层、准入规则、关税核算、EPC 入口。
---

# 螺丝供应商 Skill · 美国/加州输电（试点 v0.2）

## 本轮战略结论（2026-10-03 四路案头调研）
中国原产**带头塔螺栓**进入美国输电市场：**制度上分销商层完全敞开（加州 IOU 费率基项目无国产钢铁强制），真正的约束是价格，不是资格**——
- 叠加关税 **75~83.5%**：套件线 7318.15.20（与螺母垫圈同批报关）≈75%；≥6mm 单独线 7318.15.80 ≈83.5%——**按套件报关是默认打法也是省税打法**（IEEPA 已被推翻归零，继任层对 232 覆盖件豁免；墨西哥+美熔铸钢证书 → 系数 1.10 为最优进口路线候选）
- 带头塔螺栓**不在任何 AD/CVD 令内**（全螺纹锚杆 F1554 例外，须逐案范围判定）
- 联邦资金触达的项目层被 BABA 关死；IOU 常规费率基 + FEMA 灾后重建通道敞开
- 塔厂/EPC 层受 75% 关税 + 联邦订单国产化 + "American-made" 定位三重压制 → 中期目标（第三国产能只省 301 层——232 的 50% 全球适用）

**现实入口 = 库存型紧固件分销商**（重复订单、无产地硬约束、有亚洲进口操作经验）：
Cordova Bolt（南加州结构性紧固件大仓）→ Fastenal（官网在售 A394，SKU 11108877）→ Grainger；
第二步：T&D 金具分销商（Irby / Border States / WESCO）的耗材与 kitting 业务；
中期：塔厂（Tashjian / Valmont / Sabre）+ EPC（MYR / Quanta / MasTec——MYR/B&V 门户免费可先注册铺垫）。

## 红线（最高优先级）
1. **交付物 = 客户资格报告 + 决策链分析，不是"已发送"**
2. 不群发；触达只由人执行（playbook-outreach.md）
3. 只做案头调研，绝不以本供应商名义联系任何人
4. 绝不编造；无来源条目标 UNVERIFIED

## 文件
| 文件 | 状态 |
|---|---|
| supplier-profile.md | 占位（MISSING）——待真实供应商 intake 填写 |
| market-map.md | ✅ v2：四路调研全部回填（含 §3.1 制度缝隙 + EPC 入口） |
| qualification-rules.md | ✅ v2：本案权重 + GO 156 加分项 + 锚杆否决项 |
| targets.csv | ✅ 13 个目标（3 verified 入口 / 5 观察 / 5 中期） |
| report-template.md | 就绪 |
| playbook-outreach.md | 就绪 |

## Agent 执行流程
1. 读 `supplier-profile.md` 确认能力边界（MISSING 项列入报告"供应商侧缺口"节）。
2. 读 `market-map.md`：真买家层 = 库存型紧固件分销商。
3. 对 `targets.csv` + 平台 `lead_pools(status=approved)` 按 `qualification-rules.md` 打分。
4. 按 `report-template.md` 产出 **Top-N 客户资格报告 + 决策链分析 + 下一步建议**（给人工）。
5. 停，等人审。**绝不触达。**

## 调研状态（2026-10-03 六份调研全部回填，见 research\ca-transmission\）
- 01 塔厂与分销商 / 02 EPC / 03 准入 / 04 关税 / 05 准入补充 / 06 关税补充
- 剩余 UNVERIFIED 集中在：PG&E、SCE 官网细节（403 未直读）、各分销商 MOQ、五家 EPC 加州输电中标专项、套件线 MFN 0% 与 ≥6mm 线 8.5%（单源，需 CBP 确认）
