---
name: buyer-pool-mining
description: 买手池挖掘能力（3国×6格：美/加/澳 × 工具/建材/机械/机加工/时尚零售/展会）——产出结构化、带来源与置信度的线索清单。本地与业务系统跑同一套逻辑。
---

# 买手池挖掘（挂载入口）

完整能力包：`C:\Users\HD\muse-product-factory\capabilities\buyer-pool-mining\`，执行时读取：
1. `workflow.json` — 矩阵定义、参数、红线、outputSchema
2. `prompt-template.md` — 每格挖掘提示词（替换 {{COUNTRY}}/{{CELL_FOCUS}}）
3. `run.md` — 本地/任意 agent 运行方式（分波并行、校验、去重、落盘）
4. `api.yaml` + `integration-guide.md` — 业务系统对接（网关已自测 10/10 PASS）

**红线**：只做案头调研，不联系任何人、不发消息、不注册账号；绝不编造，每条线索带来源URL，单源标 unverified；产出仅供人工审核，禁止接自动群发。
**产出**：`lead-pools\<COUNTRY>\<cell>.csv` + 渠道结构小结。
