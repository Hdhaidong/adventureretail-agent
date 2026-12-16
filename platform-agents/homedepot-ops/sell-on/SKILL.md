---
name: sell-on-homedepot-ops
description: homedepot-ops 招商与入驻自动化——线索 intake → 资质预审 → 入驻材料清单 → 招商邮件草稿 → 审核跟踪(人工)
---

# Sell-On:homedepot-ops 招商入驻模块

> 通用流程(sell-on skill 六模块)在 homedepot-ops 平台的实例。**本地自动化;不登录后台/不代注册/不代提交/不伪造资质。**

## 入驻入口与要求

| 项 | 内容 | 口径 |
|---|---|---|
| 入驻入口 | 招商窗口期(2026 仍在华招商);1P 门户 suppliers.homedepot.com | ✅ 2026-10-03 |
| 关键要求 | **认证先行(UL/ETL 按类目)**+指定仓配;审核 8-12 周 | ✅ 2026-10-03 |

## 六模块执行

| # | 模块 | 本平台产出 |
|---|---|---|
| 1 | 线索 intake | leads CSV(platform/supplier/category/status) |
| 2 | 资质预审 | 自动规则:执照 ✅/⬜ · 履约能力 ⬜ · 类目匹配 ⬜ · 强制认证 ⬜ → 通过/待补/拒绝(建议性) |
| 3 | 材料清单 | UL/ETL 认证文件/PIM 全字段产品数据/仓配承诺/关税排查单 |
| 4 | 招商邮件草稿 | 发件/回信 = ${CONTACT_EMAIL};SMTP 默认关闭(开启需用户确认) |
| 5 | 审核跟踪 | 状态机:lead → prequalified → materials_ready → submitted → in_review → approved/rejected → live |
| 6 | 台账 | ledger.csv(平台/公司/状态/下一步/日期) |

## 红线

- 不登录平台后台、不代注册、不代提交、不伪造资质/文件
- 平台事实(入口/费率/邮箱)一律标来源+日期或 ⬜;禁止凭记忆填
- 不承诺审核通过;不声称「保进」
- 邮件发送需用户确认 + SMTP 授权(默认关闭)

## 上线后

approved → live → **转本仓运营 agent**(homedepot-ops)承接日常运营。
