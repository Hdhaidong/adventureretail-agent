# 方法对标 · 吴恩达 Agentic AI 设计模式 × Adventure Retail agent

**日期**：2026-12-13　**对标对象**：Andrew Ng（吴恩达，DeepLearning.AI）公开的 Agentic AI 设计模式框架
**性质**：方法论对标（非产品对标——查证无同名桌面产品；GitHub 724 仓均为其课程笔记）
**用户指令**：对齐 ChatGPT 桌面（产品形态）/ 吴恩达（方法论）/ OpenWorkers（运行时形态）

---

## 一、四大设计模式对照

| # | 模式（Andrew Ng 框架） | Adventure Retail agent 落点 | 对齐度 | 证据 |
|---|---|---|---|---|
| 1 | **Reflection 反思**：agent 检查并改进自己的输出 | 周报含里程碑复盘；e2e 样例带 5 条复现检查点；面板实时暴露口径漂移（2026-12-13 实战抓到台账 8→9 残留） | ✅ | 台账/面板实测 |
| 2 | **Tool Use 工具调用**：按需调用工具完成任务 | PI 工具白名单（L1=read，L2=read/edit/write，均禁 bash）+ 技能包按需加载 + `/skill:` 强制调用 | ✅ | dua-launchers.ps1 |
| 3 | **Planning 规划**：任务分解→分步执行→调整 | 说明书 §04 流程：任务规划→数据技能调用→交叉验证→报告生成，每步留痕；技能包内执行流程 5 步 | ✅ | SKILL.md 流程节 |
| 4 | **Multi-agent 协作**：多 agent 分工协同 | PI 多会话天然支持；**未系统化**——缺 Swarm 编排运行时 | ⏳ | 见下节路线 |

## 二、模式 ④ 的落地路线（pi-durable 任务图 = Swarm 承诺的落点）

- 说明书承诺：多 Agent 分工协同（每 Agent 独立 scope）+ Swarm worker 按需 3-64 个
- PI 现状：无内置 sub-agents（上游 README 自述）
- **落地路径**：pi-durable@1.10.0 的 **Task graph + child tasks**（任务图/子任务，已核读其 README）
  → 每个平台 agent（target-ops/walmart-ops/…）= 一个 durable 任务节点；运营总监角色 = 任务图编排者
  → 即说明书「Swarm 编排」在 PI 路线的实现载体
- 状态：路线已 pin（dua.md 持久层升级向），**未开发**（等 PI 冒烟通过后进入 P1）

## 三、与另两个对标的分工

| 对标 | 对齐什么 | 已完成 |
|---|---|---|
| ChatGPT 桌面 | 产品形态：开箱引导 ✅ / GUI 壳（口径降级 P2）/ 面板实时化 ✅ | 见 dua.md |
| OpenWorkers | 运行时形态：实时流（面板 Timer v1 ✅）/ 常驻 crons（durable signals 路线 pin）/ 多租户（企业版 scope） | 部分 |
| **吴恩达** | **方法论**：四大模式 3/4 ✅，模式 ④ 经 durable 任务图落地 | 本文件 |

## 四、纪律声明

- Andrew Ng 框架为其公开课程/演讲中的通用方法论归纳，本文件只做设计对照，不引用具体课程链接（未逐一核验 URL）。
- 「无同名桌面产品」结论基于 2026-12-13 三路检索（Bing CN 被「吴姓」词条污染、GitHub 全为课程笔记、npm 无相关包）；如用户另有具体产品指向，提供链接后重新核验。
