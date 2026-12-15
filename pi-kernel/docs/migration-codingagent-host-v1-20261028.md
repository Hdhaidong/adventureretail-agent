# 宿主升级迁移设计稿：pi-kernel × coding-agent（方案 A）

> 版本：v1 · 日期：2026-10-28
> 前置文档：`docs/audit-openworker-pimono-gap-v1-20261028.md`（14 维差距审计，本稿事实基础）
> 决策状态：**方案 A 已定**——宿主升级为官方 coding-agent（`@earendil-works/pi-coding-agent` v1.3.0），durable 新核继续做内核，角色收窄为**治理编排内核**。
> 本稿为设计稿，**经用户确认后才动代码**。

---

## 〇、一句话架构

**durable 管「该不该做、花多少钱、谁批的」，coding-agent 管「怎么做」；两进程之间由 host 内的 SessionDriver（SDK 驱动）+ session-guard（内联治理扩展）两座桥连接。审批边界不动——消息进 coding-agent 之前人已批完。**

---

## 一、角色重定义（回答「durable 还能继续做内核吗」）

| | 迁移前（自研全栈内核） | 迁移后（方案 A） |
|---|---|---|
| durable 定位 | 全栈内核：账本 + LLM 循环 + 工具 + 压缩 | **治理编排内核**：账本 + 队列 + 闸门 + 审批状态机 + 预算 + 抑制 |
| durable 保留 | — | task-queue / draft-gate / message-gateway / audit-log / CostLedger / session-roots（策略源）/ request-broker / escalation / datastore / data-delivery / Agent Mesh 账本 |
| durable 让出 | — | 单会话 LLM 循环、工具执行、压缩、会话文件持久化、模型供应商接入、MCP 连接、技能/模板/扩展加载 |
| host 定位 | 自研 agent loop 执行器 | **coding-agent SDK 宿主**（进程形态不变，只换引擎） |

结构上仍是既有「DO 治理核 + 本地 host 执行」双进程，**只换 host 里的执行引擎**。durable 的全部治理资产不搬家、不重写，只换挂接点。

---

## 二、目标架构

```
外部入口（邮件 / IM / Webhook / cron / 面板）
        │
        ▼
┌─────────────────────────────┐
│  durable 治理核（不变）        │   task-queue（schedule/catchup/manual，requestId 幂等）
│  · message-gateway 审批闸门   │   draft-gate → outbox（邮件草稿人批后投递）
│  · CostLedger + agent_pause  │   request-broker（unattended 抑制）
│  · audit-log 全量 JSONL      │   Agent Mesh 账本（一层嵌套刹车、预算父子组合）
│  · session-roots 策略源      │   escalation
└──────────┬──────────────────┘
           │ 既有 RPC（host ←→ durable）
           ▼
┌─────────────────────────────────────────────┐
│  host 进程（Node，形态不变，引擎替换）           │
│  ┌───────────────────────────────────────┐  │
│  │ SessionDriver（新）                     │  │  createAgentSession({cwd, …})
│  │  · 按任务创建/复用 AgentSession          │  │  prompt / steer / followUp / abort
│  │  · 会话生命周期 ↔ task 绑定              │  │  session.subscribe(事件流)
│  └───────────────┬───────────────────────┘  │
│                  │ SDK（@earendil-works/pi-coding-agent）
│  ┌───────────────▼───────────────────────┐  │
│  │ coding-agent 会话运行时                  │  │  LLM 循环 / read·bash·edit·write 工具
│  │  · 会话 JSONL 树持久化                   │  │  auto-compaction / MCP / skills
│  │  · + session-guard 内联治理扩展（新）      │  │  六供应商 model 接入
│  └───────────────────────────────────────┘  │
└─────────────────────────────────────────────┘
```

### 驱动通道选型：SDK 直嵌（首期），RPC 备用

| 通道 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| **SDK**（`createAgentSession`，in-process） | 直接 TS 类型；内联扩展注入治理钩子最自然；`SessionManager` 可直读会话树；无子进程管理 | LLM 调用与 host 同进程（与现状相同，无回退） | **首期采用** |
| RPC（`pi --mode rpc` 子进程 / `rpc-entry`） | 进程隔离、崩溃不连坐、星轨已验证（runtime.prompt） | JSONL 协议维护、扩展经文件加载 | M3 后按需（隔离诉求时切换，协议面已铺好） |

> 星轨组合手法印证（审计 §2.1/§2.7）：`runtime-desktop/package.json:21-30` 直接依赖 coding-agent；`scheduler/task-executor.ts:83-179,229-267` 以 same/new-session 显式绑定驱动会话。我们取其骨架，治理面全部换 pi-kernel 自有资产。

### session-guard：治理钩子的唯一注入口

SDK 会话不自动加载 CLI 内建扩展，`DefaultResourceLoader({ extensionFactories })` 是官方指定的注入位（`docs/sdk.md`「Inline extension factories」）。session-guard 作为一个内联扩展工厂，携带任务上下文（taskId、roots、预算、审批回调）注册全部治理钩子——**不改 coding-agent 一行源码**。

---

## 三、治理资产桥接映射表（核心）

| # | pi-kernel 资产 | coding-agent 挂接点 | 保真度 | 设计说明 |
|---|---|---|---|---|
| 1 | **draft-gate 草稿闸门 + outbox** | 无需挂接 | **100%** | 审批边界在 durable：外部消息 → message-gateway → 人批 → 才由 SessionDriver `session.prompt()`。coding-agent 只见到已批消息，对审批零感知。邮件出站走 outbox 不涉宿主 |
| 2 | **message-gateway 审批状态机** | 同上 | **100%** | 会话运行时替换不改变消息入口。工具级实时审批（危险 bash 等）不依赖 `ctx.ui.confirm`（SDK 模式无 UI）——由 session-guard 的 `tool_call` handler 回调 durable 审批 API，panel 呈批后 resolve `block/reason`（见 #5） |
| 3 | **audit-log 全量回放** | `session.subscribe` 全事件流 + `get_entries(since)` 官方游标 | **增强** | 治理账本照旧记 durable 事件；会话 JSONL 树成为第二份证据（模型上下文账本）。entry id 即持久游标，断点续传跨 host 重启成立（`docs/rpc-commands.md` get_entries） |
| 4 | **CostLedger + agent_pause 熔断** | `message_end.usage`（回合级）+ `tool_result.usage`（工具级，嵌套自动聚合到调用者）订阅归账；超限 `session.abort()` | **保真，双粒度** | 嵌套工具 usage 每层向上归集（extensions.md「nestedCalls」），账不漏。熔断从「内核内 pause」改为「Driver 侧 abort」，语义等价 |
| 5 | **session-roots 读写分级** | ① `createAgentSession({cwd})` 粗粒度边界；② session-guard `tool_call` handler 细粒度：read/write/edit/ls/find/grep 查 `event.input.path`，bash/powershell 查 `event.input.command`，越级 `block + reason` | **完整实现** | 官方无内建 path guard，但 protect paths 是扩展典型用法（extensions.md L7）。文件工具参数统一为 `path`（read.ts:15 / write.ts:12 / edit.ts:34 / ls.ts:12 / find.ts:30 / grep.ts:23）。「读写分级」语义由 durable 下发的 roots 策略定义，guard 只执法 |
| 6 | **request-broker unattended 抑制** | durable 侧不变（消息入口未动） | **100%** | 星轨 `withUnattendedSessionModes` 临时提权-还原的等价物：durable 按 unattended 策略决定注入或拒绝，提权与还原记录进 audit-log（比星轨多一步还原审计） |
| 7 | **Agent Mesh 嵌套刹车 + 预算父子组合** | session-guard `pi.registerTool("Task")` 代理工具 | **反超** | coding-agent **无内置 subagent**（源码 grep 验证：内置工具仅 read/bash/edit/write/find/grep/ls/powershell）。模型要派子任务必须调 Task 工具 → 回 durable task-queue → 派子会话并注入子预算。嵌套不发生在 coding-agent 黑盒里，durable 全程可见，一层刹车天然成立。`nestedCalls` 只发生在 `ctx.executeTool` 同会话嵌套（有界记录：8KiB args/32KiB results/256 条），与 Mesh 语义正交 |
| 8 | **task-queue** | 执行端换 SessionDriver | **100%** | JSONL 先落盘、requestId 幂等、三触发不变。顺手补齐审计 §2.7 两细节：same/new-session 显式绑定（`AgentSessionRuntime.newSession/switchSession`）+ 临时提权还原（见 #6） |
| 9 | **compaction** | coding-agent 内建 auto-compaction + `compact` 命令 + compaction 事件 | **移交** | 压缩主权让给官方（省一份自研维护）；durable 订阅 compaction_start/end 记账，`durable/compaction.ts` 退役为策略配置（阈值/开关经 RPC `set_auto_compaction`） |
| 10 | **escalation** | durable 侧不变 | **100%** | 触发源从自研 loop 事件换成 session 事件流，路由逻辑不动 |
| 11 | **三层安全模型** | 审批在 durable（第 1 层）/ 细粒度在 session-guard（第 2 层）/ 沙箱走官方 containerization（第 3 层：Plain Docker / OpenShell / Gondolin micro-VM，审计 §2.10） | **保持** | 第 3 层从「自研计划」变「官方选项接入」，净省 |

### 审计报告三个 🔴 的消解对照

| 审计维度 | 迁移后 |
|---|---|
| 2.1 扩展/热加载 | coding-agent 扩展体系（jiti 加载、`ctx.reload()`）+ 官方 chord 在上游可选；pi-kernel 自研静态装配退役 |
| 2.2 RPC/SDK | SDK 直嵌 + 官方 RPC 命令集（prompt/steer/follow_up/abort/clear_queue/new_session）全量继承 |
| 2.3 分发 | `pi install`（npm/git/local 三源，package-manager-cli.ts:50-89）兼容协议，skills-registry 转型为安装器 |

---

## 四、两个待验证项的验证结论（本稿新增证据）

**4.1 session-roots 细粒度分级：成立。**
- 粗粒度：SDK `cwd` 选定会话工作区（项目资源发现、内建工具路径都挂 cwd，docs/sdk.md「cwd selects the workspace」）
- 细粒度：`tool_call` 事件可原地改参、可 block（`extensions/types.ts:1454-1463`：`ToolCallEventResult { block, reason, terminate }`），每个工具带类型化 input（如 `BashToolCallEvent.input: BashToolInput`）
- 原设计稿预判「细粒度或需扩展代理文件工具」——不需要代理，拦截执法即可，文件工具本体保留官方实现

**4.2 Agent Mesh 嵌套预算：成立且更稳。**
- 预判风险「subagent 嵌套若在 coding-agent 内部，durable 只见回合总账」——**风险不存在**：coding-agent 无 subagent 机制，派子任务的唯一通道是我们注册的 Task 代理工具
- 预算传递路径：父任务预算（durable 账本）→ Task 调用 → task-queue 子任务 → 子会话 guard 携子预算 → `message_end.usage` 归账回父
- 一层嵌套刹车：durable 在 Task 工具调用处判深度，>1 层直接 block——执法点比原设计更前置

---

## 五、外围适配

| 外围 | 动作 |
|---|---|
| **panel（Web 面板 8901）** | 不动——面板本来就只对 durable RPC 说话。新增视图：会话树浏览（get_tree/get_entries）、CostLedger 新粒度展示 |
| **OpenAI 兼容网关** | 保留。model=agentId 语义由 durable 映射到 SessionDriver 的会话模板；chat/completions → message-gateway 照旧 |
| **skills / prompts** | 发现与加载交给 coding-agent（`DefaultResourceLoader`）；pi-kernel skills-registry 转型为 pi install 兼容的安装器（P0-2 路线不变） |
| **邮件链路** | draft-gate → outbox → Gmail 连接器（P1-7 路线不变），与本次迁移零交集 |
| **测试基线（317 项）** | durable 侧测试全保留；自研 loop/工具的测试随代码在 M3 退役；新增：SessionDriver e2e、session-guard 拦截单测、CostLedger 双粒度归账对账测试 |
| **版本锁定** | `@earendil-works/pi-coding-agent@1.3.0`（pi-mono vendor 锁定），升级走显式 bump + 扩展类型契约 typecheck |

---

## 六、分阶段计划（先并行验证，后切流，再收尾）

### M0 · 依赖接入（半天级）
- host 增加依赖（本地 pi-mono workspace 引用或打包产物），锁 1.3.0
- 冒烟：host 进程 `createAgentSession()` 跑通一次 prompt（不接 durable）

### M1 · 并行验证（不切流，旧引擎照跑）
- 新增 `host/session-driver.ts`：任务 → 会话绑定（same/new 策略）、prompt/steer/abort、事件流转发 durable
- 新增 `host/session-guard.ts`（内联扩展工厂）：tool_call 守卫（roots + 危险命令回调审批）、usage 归集（message_end/tool_result → CostLedger）、audit 转发、Task 代理工具注册
- e2e 链路验收：durable task → 人批 → SessionDriver 执行 → guard 拦截越界写 → CostLedger 归账 → audit 游标续传 → Task 工具派子会话（预算父子组合）
- 验收标准：4/7 号资产（CostLedger、session-roots）在会话内取证无缺口

### M2 · 执行引擎切换（灰度）
- task-queue 执行端双跑（旧 loop 与 SessionDriver 按任务开关），对账一周
- compaction 移交（auto-compaction 开、`durable/compaction.ts` 降级为策略配置）
- CostLedger / audit-log 数据源切换，双写对账后切单写
- 回退预案：开关拨回旧引擎，账本无回滚（双写期数据兼容）

### M3 · 收尾
- 删自研 agent loop / 工具实现 / 压缩调用面及其测试
- OpenAI 网关、panel 视图对齐新链路
- `README.md` 架构章节重写（v1.2.0）；ADR 记录宿主升级决策（审计 §2.14 ADR 编号化顺势落地）
- 可选：RPC 隔离模式或 containerization 接入（第 3 层安全）

---

## 七、风险与对策

| 风险 | 对策 |
|---|---|
| 扩展 API（extensions/types.ts）随官方版本演进 | 锁 1.3.0；升级门禁 = 扩展类型契约 typecheck + session-guard 单测全绿 |
| SDK 模式无 TUI，依赖 `ctx.ui` 的交互不可用 | 原则化：一切人机交互走 durable（审批 API / panel），guard 不碰 ctx.ui；官方 RPC Extension UI 协议留作 RPC 模式备用 |
| LLM 调用与 host 同进程（长任务占进程） | 与现状等价，无回退；M3 后可选 RPC 子进程隔离（协议面已铺） |
| 模型不认识 Task 代理工具、滥用或拒用 | 工具描述 + `before_agent_start` 注入任务级 system prompt 段（官方支持 prompt sections 增量）；上线后统计 Task 调用率 |
| pi-mono 上游移动（badlogic 仓库演进） | vendor 锁定 + 版本 bump 审查（升级时重跑本稿第三节映射表核对挂接点） |
| 会话文件与 durable 账本双源不一致 | get_entries 游标定期对账（M2 双写期建立对账任务，切单写后降频） |

---

## 八、证据索引

### 官方 coding-agent（v1.3.0，本地 D:\Hdhaidong-dev\standard-library\pi-mono）
- `docs/sdk.md`：createAgentSession / cwd / SessionManager.inMemory / AgentSessionRuntime / DefaultResourceLoader extensionFactories / SDK 不自动加载 CLI 内建扩展
- `docs/extensions.md`：registerTool(registerCommand/registerProvider/registerMcpServer/appendEntry) / tool_call 可改参可 block / protect paths 为扩展典型用法 / nestedCalls 有界记录与 usage 归集 / annotations 审批判据示例
- `docs/rpc-commands.md`：prompt/steer/follow_up/abort/clear_queue/new_session / **get_entries(since) 持久游标** / get_session_stats(tokens/cost/contextUsage) / fork/clone/switch_session / bash(excludeFromContext)
- `src/core/extensions/types.ts:1193-1203`（ToolCallEventBase）、`:1454-1463`（ToolCallEventResult block/reason/terminate）、`:966,998,1282,1488`（usage 事件位）
- `src/core/tools/`：read.ts:15 / write.ts:12 / edit.ts:34 / ls.ts:12 / find.ts:30 / grep.ts:23（统一 path 参数）；bash.ts / powershell.ts（command 参数）；**无 subagent/Task 工具**（grep 验证）
- `src/core/session-cwd.ts`：会话 cwd 持久化与缺失回退
- `docs/containerization.md`：三层沙箱选项（经审计报告转引）

### pi-kernel（治理资产现位）
- `durable/`：app.ts（内核装配）、task-queue.ts、draft-gate.ts、message-gateway.ts、session-roots.ts、request-broker.ts、escalation.ts、compaction.ts、datastore.ts、data-delivery.ts、progress-list.ts、collab-board.ts
- `host/kernel-app.ts`（现 host 入口，本次引擎替换标靶）
- `README.md` v1.1.0：Agent Mesh v0.7（:398-421）、CostLedger + agent_pause（:480-485 三层安全模型）

### 星轨 OpenWorker（组合手法印证，经审计报告）
- `packages/runtime-desktop/package.json:21-30`（依赖 runtime-core + coding-agent + runtime-mcp + runtime-storage）
- `scheduler/scheduler.ts:38-49,78-155` + `task-executor.ts:83-179,229-267`（same/new-session 绑定、withUnattendedSessionModes 临时提权还原）
- `batch-tasks/batch-task-executor.ts:82-185,441-584`（per-project 并发 + pLimit，P1-5 批量执行器移植蓝本）
