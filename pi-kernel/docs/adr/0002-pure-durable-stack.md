# ADR 0002 — 纯 pi-durable 单栈（Cordis 微内核弃用路线）

> 状态：已接受 · 日期：2026-12-10 · 决策者：host
> 背景：host 口径「PI durable 为源头全部从新写」——pi-kernel 从「自研 Cordis 内核 + pi-durable 持久化」双栈收敛为**纯 pi-durable 单栈**。

## 决策

1. **pi-durable 为唯一运行时源头**：装配根 = `durable/kernel-native.ts`（`createNativeKernelApp`），全部能力走官方原语（defineDoc / defineTask / defineExtension / defineTool / Harness）。
2. **弃用 Cordis 微内核**：`kernel/kernel.ts` + `kernel/services.ts` + `kernel/plugins/*` + `host/kernel-app.ts`（createKernelApp）进入弃用路线——不新增功能，M3 收口后移除。
3. **`kernel/core/` 保留**：实证为**纯计算层（零 Cordis 依赖）**——experience / batch-executor / control-rpc / hot-reload / mcp-client / processing-session / package-manager / agent-runner / model-client / turn 全是普通 TS 类与函数，durable native 模块直接复用（类型 + 打分 + 协议 + ReAct 循环体）。

## 依赖地图（2026-12-10 实证）

| 层 | 内容 | 依赖 | 处置 |
|---|---|---|---|
| `durable/*-native.ts`（13 模块） | 官方原语版能力面 | `kernel/core/`（纯计算）+ `kernel/types.ts`（纯类型） | **保留，未来主栈** |
| `durable/kernel-native.ts` | 纯 durable 装配根 | 仅 durable/* | **未来唯一装配入口** |
| `kernel/core/*` | 纯计算（ReAct 循环体/协议/打分/SMTP 客户端逻辑在 plugins/mailer） | 零 Cordis | **保留**（Phase 3 不删） |
| `kernel/kernel.ts` + `kernel/plugins/*` + `host/kernel-app.ts` | Cordis 微内核 + 插件壳 | chord Kernel | **弃用**（M3 删） |
| `cli/cli-app.ts` | durable 主装配（面板/任务/频道/草稿） | 仅 `plugins/mailer.ts` 的 createMailerTransport/createDraftDeliverer（迁移到 durable 侧后即零依赖） | **保留**，收口时切 kernel-native |

## 已落地（Phase 1+2+on-ramp）

13 个 native 模块 + 装配根，自测全绿（见 `test/selftest-*-native.ts`）；关键约束两条：
- `defineTask` 服务**先装后跑**：`app.registry.install(ext)` 且 `defineExtension` 必须带 `tasks: [taskDef]`，漏任一则任务永不执行、`waitForTask` 永挂。
- Doc/Task 泛型约束 `JsonObject`：**type alias 可、interface 不行**。

## 收口清单（M3）

1. ✅ `cli-app.ts` 的 mailer 依赖迁到 durable 侧（`durable/mailer.ts`，plugins 转弃用 shim）——cli-app 零 plugins 依赖。
2. ✅ 消费方切换：`cli/agent-native-main.ts` 纯 durable REPL（createNativeKernelApp + root.submit/wait/entries + 会话全链自测 8/8）。
3. **ReAct 循环本体 = pi-durable 原生**（2026-12-10 README 实证，无需自迁）：
   - durable 会话**就是 agent loop**（模型轮次/工具调用/审批全官方）——faux 会话 dump 证实 native 工具已 `toolsAdded` 进会话。
   - **20 角色 = per-conversation Agent**：`conversation.configure({ instructions, model, extensions })` 一提交切换（官方 `pi.agent` Doc）。
   - **system prompt = extension sections**（官方 section 渲染机制）。
   - **Agent Mesh ≈ 官方 subagent**（`ownership: { kind: 'task' }` + `configure` + submit/wait；含持久后台型）——我的 mesh 治理(预算/深度/自治)作为包装层叠加。
   - **成本 = 官方 `pi.usage` Doc**（spend 账本原生）。
4. ✅ Cordis 层已移除（v2.0.0，2026-12-11 执行）：`kernel/{kernel,services,scheduler,events,approval,execpolicy}.ts`、`kernel/plugins/*`（15 个，含 mcp-host）、`host/kernel-app.ts`、`cli/agent-main.ts` 全部墓碑化；`selftest.ts` 重写为纯计算层三段（rollout/context/model-client）；3 个测试移植到 kernel-native（experience-agent/mcp-agent/standard-agents）；`selftest-own-data.ts`（Cordis 版）弃用。验证：typecheck 0 + npm test 48 套件 EXIT 0。
5. ✅ 版本号 v2.0.0。

---

## 附：OpenWork 42 包实证与对齐策略（2026-12-11）

`different-ai/openwork`（24.7K★）packages/ 实测 **42 包**：执行/沙箱 11 个（sandbox + Daytona/Freestyle/MicroSandbox/Differently 四供应商 + world + computers/computer-use + remote-desktop/sessions + headless-threads）· MCP 5 个（apps/enterprise-client/enterprise-mock/ui-mcp/opencode-plugin）· 集成 6 个（email/calendar/documents/browser-tabs/automations/artifacts）· 产品面 10+（ui/presentation/workbook/review/features/analytics/sdk/cli/bootstrap/install-config/managed-deployments）· 工程 4（paths/types/codemode/docs）· ee/ 企业版。

**差距结论**：架构差距已清零（v2.0.0 后同构：durable 会话+工具+MCP+人设+评估）；剩余为产品/基础设施规模差距——①沙箱/远程执行（最大）②集成套件（calendar/documents/artifacts）③SDK 公开发布 ④MCP apps UI。

**对齐策略**：不抄 42 包。按"电商专用 agent"定位只补三件——
1. 沙箱供应商抽象（SandboxProvider 接口 + local/docker 实现，bash 走 provider 接治理）；
2. documents + artifacts 两个 durable 模块；
3. control-client 发布为 npm SDK。
其余（remote 电脑、企业 MCP、产品 UI 规模）明确不追。

---

## 附二：DSH 官方源码对照（2026-12-11，deepseek-ai/deepseek-harness 293K★）

官方开源证实（MIT · TypeScript · "Everything is a Plugin" · topics 带 cordis）。packages/ 实测 **60 包**：
core(Cordis 微内核)/host/bundle/extensions · goal/guard/sandbox · schedule/jobs · session/compaction/context/spill ·
shell/subprocess/fs · mcp · skill/workspace/storage · browser-use/computer-use · subagent/team · llm · todo ·
sdk · boot · credentials/identity/account · connector · acp/ptc-runtime/lsp/typert/plan 等。

**架构分岔**：DSH 保留 Cordis 插件内核（平台生态定位，第三方插件市场 + dsh-desktop/dsh-Go 生态）；pi-kernel v2.0.0 弃插件内核
（自有产品定位，17 模块自持状态）。两条路均有理——平台收"插件税"，产品免交。

**镜像对照**：goal/guard/sandbox/schedule/jobs/workflow/session/compaction/context/spill/shell/subprocess/fs/mcp/skill/
workspace/storage/browser-use/computer-use/subagent/team/llm/todo/boot —— 22+ 包在 pi-kernel 有对应实现（多轮吸收实证）。
**pi-kernel 独有增量**：marketplace+license（卖插件闭环）· channels-native（真实渠道过闸）· evals（20 角色契约）·
持久化纪律统一（defineDoc 一个原语 vs 60 包各自 storage）· 20 电商角色。
**pi-kernel 仍缺**：credentials/identity/account（凭据模块）· acp/ptc-runtime/lsp（低优先）· OS 级沙箱（与 Codex 同缺口）。
