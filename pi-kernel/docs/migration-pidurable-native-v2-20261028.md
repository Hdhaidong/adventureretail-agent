# 迁移设计稿 v2：完全落在官方 pi-durable（PI 1.0）上

日期：2026-10-28 ｜ 状态：用户已确认，开工 M0
前置：v1 稿（migration-codingagent-host-v1-20261028.md）写于「durable 自研地基」前提，已被用户指令「完全在 pi durable PI 1.0 上开发」取代。v1 中 coding-agent 侧结论（扩展面/RPC/SDK/星轨参照）仍有效；本稿只改 durable 侧地基与资产映射。

## 1. 官方 pi-durable v1.3.0 能力面（探查结论）

源码：`D:\Hdhaidong-dev\standard-library\pi-mono\packages\durable\`（`@earendil-works/pi-durable`，type: module，无 bin）。

依赖：`pi-ai`（六供应商模型层）+ `chord`（JSON delta）+ `pi-codemode` + photon。**不依赖 coding-agent；coding-agent 也不依赖它**——pi-mono 内两条平行体系：coding-agent = 官方终端产品（pi CLI），durable = runtime 库（自足 agent 能力）。

主入口导出面（src/index.ts）：
- `createSession(storage, {now?, documentRetentionMs?})`（session/session.ts:69）——Session kernel：单 mutation line、Transaction、rewindable history、forks、observation、快照缓存淘汰
- `Harness`（harness/harness.ts）+ `createRegistry`（harness/registry.ts）——任务执行层；`resolveAgent(id, snapshot, context)`、`buildEnv`（从 AgentDoc.cwd 构建执行环境）、`usage(context)`（UsageDoc 汇总）
- `defineTask(definition)`（tasks.ts）→ TaskDefinition{phase 状态机}；官方任务：`GenerationTask`（LLM 生成）、`ToolTask`（嵌套工具调用）、`CompactionTask`（压缩，含 SummaryRequest）
- `AgentDoc = defineDoc<AgentState>({kind:"pi.agent", version:1, scope:"conversation", history:"rewindable", fork:"asOf"})`（harness/agent.ts:43）——字段：model/thinkingLevel/extensions/tools/modelTools/instructions/**cwd**；`configure(tx, conversationId, change)` 运行时改；`createAgent`：task-owned conversation 自动复制 owner 的 AgentDoc（嵌套继承官方内建）；`addTools(tx, id, names)` 工具热加
- `InboxDoc`（harness/inbox.ts:20）——per-conversation submission 队列，InboxState{items[]}；steeringMode/followUpMode 默认 "one-at-a-time"（resolveSettings）
- `UsageDoc` + `LiveDoc`（harness/usage.ts / live.ts）——用量；运行中工具调用实时发布；嵌套调用结束官方归集 spend/执行时长/error（NestedToolSummary/NestedCallDoc）
- `defineDoc/defineDocFamily`（documents.ts）——四作用域：session / conversation-latest / conversation-rewindable / task；**migrate(value, fromVersion) 迁移链**；checkpointWhen；fork:"asOf"
- `defineExtension/defineTool/hook/section/wrapSection/wrapTool`（harness/define.ts）——钩子：HooksOf/HookApi/HookResult/ToolHooks（types.ts）
- Storage 三后端：`MemoryStorage`（storage/memory.ts）、jsonl（storage/jsonl/node.ts）、sqlite（storage/sqlite/node.ts + cloudflare.ts + migrations.ts + schema.ts）
- 官方策略默认：DEFAULT_RETRY_POLICY{maxRetries:3} / DEFAULT_COMPACTION_POLICY{reserveTokens:16384, keepRecentTokens:20000, backgroundTokens:32768} / DEFAULT_PROGRESS_POLICY{100ms}
- 原生工具（tools/）：bash/read/write/edit/edit-diff/file-mutation-queue（文件互斥）/path-utils/image
- `watchEvents` + AgentEvent/AgentEventStream/SnapshotEvent（harness/events.ts）——事件流观察
- testing/：storage-conformance、env-conformance、assertions、runner——sqlite 首启跑 conformance 用这个

## 2. 资产映射（12 项，已确认）

| pi-kernel 现有 | 官方原语 | 判定 |
|---|---|---|
| datastore.ts（自研 JSONL） | Storage jsonl→sqlite + defineDoc + migrate | 删自研，直接换 |
| task-queue.ts | defineTask + TaskGraph + Harness scheduler | 删自研，直接换 |
| compaction.ts | CompactionTask + DEFAULT_COMPACTION_POLICY | 删自研，直接用 |
| CostLedger | UsageDoc + LiveDoc.spend + 嵌套归集 | 删自研，直接换 |
| Agent Mesh（Task 代理回环） | ToolTask + NestedCallDoc + owner AgentDoc 继承 | 重构为官方嵌套 |
| 自研 agent loop | Harness + GenerationTask + DEFAULT_RETRY_POLICY | 删自研，直接用 |
| draft-gate.ts | InboxDoc + Submission 流 | 重写为官方 Submission |
| message-gateway.ts | InboxDoc + steering/followUp 排队 | 重写为官方排队 |
| session-roots.ts | AgentDoc.cwd（配置面）+ tool hook 拦 input.path/command（执法面） | 配置换官方，执法留 hook |
| request-broker.ts | Submissions + ConversationCreateOptions/fork | 大部分换官方 |
| escalation.ts | defineExtension/hook/HookApi | 移植为官方 hook |
| audit-log.ts | rewindable history + watchEvents | 存储换官方，读接口保留 |

治理核保留价值面（官方没有、长在官方原语上）：
- 审批单 = defineDoc（rewindable）+ defineTask（审批检查任务）
- 预算簿 = defineDoc + hook 在 GenerationTask 前后执法（block/abort）
- 范围声明 = defineDoc → 写 AgentDoc.cwd + tool hook 拦截

## 3. 目标架构（双入口，桥只剩一条）

```
durable 治理核（pi-kernel：审批Doc/预算Doc/范围Doc + defineTask 治理任务 + hooks）
        │ 全部长在官方原语上
pi-durable v1.3.0（Session + Harness + AgentDoc + Inbox/Usage/Live/NestedCall + Storage jsonl→sqlite）
   ├─ 自动任务：Harness 原生跑 GenerationTask（零桥接，替代原 Task 代理回环）
   └─ 人工入口：pi CLI + session-guard 扩展注入（方案 A 的桥，收窄保留）
```

## 4. 迁移路径

- **M0 地基替换**：durable/app.ts 接 `createSession(SqliteStorage)` + `createRegistry`；治理 Doc 全部 defineDoc（带 migrate）；旧 JSONL 一次性导入脚本
- **M1 任务面**：task-queue/draft-gate/message-gateway/compaction 换官方；escalation 移植 defineExtension hook
- **M2 收口**：CostLedger→UsageDoc；Agent Mesh→官方嵌套；audit-log 读接口切官方游标；删自研 loop 与 JSONL 尾巴；session-guard 桥接 pi CLI（v1 稿 SDK 方案：DefaultResourceLoader({extensionFactories}) 内联注入）

实现期注意：
- submissions/registry/scheduler 内部细节 M0 精读 harness/submissions.ts、registry.ts、scheduler.ts
- sqlite 后端首次启用，先跑官方 testing/storage-conformance
- 自研模块删除前先保 CostLedger 双粒度（message_end 回合级 + tool_result 工具级）语义不丢
- pi-kernel 现有 selftest（test/selftest-durable.ts 等）作为迁移验收基准，逐模块改造后保持全绿

## 5. 红线（继承）

星轨是开源桌面产品、基于官方 pi-mono（非商业产品）；Webhook 是技术不独立成页；底座零业务；standard-library 提交 7fc76c0 勿 amend。
