# 纯 Agent 技术规格书 v1.0（PAS-v1.0-20261023）

| 项 | 值 |
|---|---|
| 状态 | 冻结（v1.1.0 基线） |
| 范围 | PI 路线（pi-mono code 模式）`pi-kernel` 底座 |
| 不含 | MIC/CRM/Target 等业务插件、桌面壳、DSH 宿主 |
| 事实来源 | `pi-kernel` 提交 `b1d7ae3`；台账 `docs/PI-v1.1.0-implementation-20261023.md` |

## 1. 定义

纯 Agent = 与平台/行业/业务无关的运行时与治理底座。判定：
1. 无平台字段；业务内容只能由宿主/插件注入；
2. 写操作可被审批闸门拦截；
3. 卸载全部业务插件仍可启动、可测试。

## 2. 分层

```
接口层  CLI（cli/） · Web 控制台（panel/ + projections.ts）
能力层  durable/*（任务/网关/清单/连接/知识/通知/persona/…）
治理层  审批闸门 · 自治三档 · 审计 · 沙箱根 · 工具咽喉点
运行时  pi-durable Harness（会话/模型/rollout/幂等）
```

依赖方向只能自上而下；能力层模块间只经 service/事件交互。

## 3. 模块规格（契约摘要）

| 模块 | 关键契约 | 持久化 |
|---|---|---|
| `app.ts` | `createDurableApp({stateDir, model?, extensions?})` | `conversations/` JSONL |
| `task-queue.ts` | 状态 `pending→running→done/failed/quarantined`；cron/补跑/手动/认领；崩溃恢复 | `tasks.jsonl` |
| `progress-list.ts` | 三态；至多一个 `in_progress` | `progress.jsonl` |
| `message-gateway.ts` | 渠道目录/收件箱/seq 水位线；附件落 `inbox/`；出站仅宿主 | `messages.jsonl`、`channel-read.json` |
| `draft-gate.ts` | `pending→approved/rejected/sent`；AI 仅草稿 | 草稿 JSONL + outbox |
| `business-registry.ts` | 业务线/状态/KPI；`business_list` 只读 | `business.jsonl` |
| `connections-registry.ts` | 连接状态/健康巡检；`connection_list` 只读 | `connections.jsonl` |
| `knowledge-pack.ts` | `pack.json` + Markdown；sha256 可选；检索评分 5/3/1 | 只读目录 |
| `notification-center.ts` | 站内信持久化 + 系统通知瞬时 | `notifications.jsonl` |
| `persona.ts` | 内置 default/ops/analyst + 自定义；当前 persona 持久化 | `persona.json` |
| `collab-board.ts` | propose→approve→claim→submit→verify；journal | `collab/*.jsonl` |
| `request-broker.ts` | question/plan/directory；无人值守 auto | `requests.jsonl`、`unattended.json` |
| `session-roots.ts` | workspace 隐式根 + extra 授权根 | 投影 + 事件 |
| `data-delivery.ts`+`datastore.ts` | manifest→hash→下载→sha256→入库；raws/snapshots/meta | `datastore/` |
| `compaction.ts` | 只压 outbound；compact/reset 仅宿主 | 事件 |
| `escalation.ts` | 双触发不中断 + 双向通知 | 事件 |

## 4. 数据契约

1. append-only，禁止原地改写；
2. 启动逐行回读，坏行/半行跳过；
3. ID：`task-<n>`、`m-<seq>`、`n-<seq>`，其余前缀+时间戳随机；
4. 时间 ISO 8601 UTC；
5. 所有 JSONL 事件含 `at`；消息含 `seq`。

## 5. 工具契约

- `defineTool({name, description, parameters, execute})` → `{output:[{type:'text',text}]}`。
- `write:true` 必须进 `writeTools`；审批经 `tools/pre-execute`（`blocked` / `ask`）。
- 模型不得持有：配置/权限/审批裁决/压缩触发/连接凭据/业务清单写。
- 命名 `<domain>_<verb>`；读写动词分离。

## 6. API 契约

- 读：`/api/overview`、`/api/tasks`、`/api/sessions`、`/api/channels`、`/api/drafts`、`/api/businesses`、`/api/connections`、`/api/notifications`、`/api/persona`、`/api/knowledge`、`/api/collab/*`、`/api/compaction`、`/api/data/sources`
- 宿主/UI 写：`POST /api/tasks`、`POST /api/channels/:id/message`、`POST /api/drafts/:id/approve|reject|edit|deliver`、`POST /api/connections`、`POST/PUT /api/notifications*`、`PUT /api/persona`
- SSE：`GET /events?topics=`；鉴权 Bearer / `access_token`（仅本机绑定）。

## 7. 安全红线

1. AI 不扩权（配置/权限/审批/凭据/压缩均非模型工具）；
2. AI 不自行外发（草稿→人工批准→投递）；
3. 写操作可拦、被拒不自动重试；
4. 数据源隐藏（凭据/binding/manifest URL 不上投影）；
5. 面板只读、`textContent`；
6. 沙箱最小化（workspace + 显式 extra 根）。

## 8. 非功能

- 崩溃可恢复；requestId 幂等；坏行不阻断；
- Node ≥22；`pi-durable ^1.3.0`；typecheck 需 ≥4GB 堆；
- 面板 8s 轮询 + SSE；消息历史默认 50。

## 9. 验收（v1.1.0）

| 项 | 结果 |
|---|---|
| `npm test` 17 套 | ✅ |
| 断言 490（310+180） | ✅ |
| `npm run typecheck` | ✅ 0 错误 |
| 纯底座冷启动 `AR_CRM=0 AR_MIC=0` | ✅ |
| 写工具审批 | ✅ |
| 面板只读 + SSE + 深链 | ✅ |
| 任务书 A–J | ✅ 33/33 |

未达标（发布门禁）：无 `v1.1.0` tag、无 Release、无产物。

## 10. 扩展点

业务插件（`defineExtension` + 写名单）、路线适配（只做装配差异）、知识包（目录契约）、Persona（`persona.json`）、频道/连接（宿主注入）。

## 11. 版本

语义化版本；发布门禁：干净工作树 → 全量测试+typecheck → 合 main → tag → Release（附 SHA256）。本规格随 major 复核。

## 12. 非范围（明确排除）

| 项 | 归属 |
|---|---|
| CRM（客户/销售管道/跟进/驾驶舱） | 业务插件，**opt-in**；不属于标准 Agent，未装配时面板不展示 |
| 审批队列 / 管道健康 / Agent 排行 / 预警 / 规则设置 | **部署工作流规则**（见 `DEPLOYMENT-WORKFLOW-RULES-v1-20261023.md`），由 CI/发布系统判定；本底座只提供审批闸门、审计、状态投影与通知原语 |
| 中国制造网 / Target / Whatnot 等平台字段 | 业务插件或平台连接器 |

**判定口径**：删除 `crm-plugin/`、`mic-plugin/` 后，本规格所列模块与验收项仍应全部成立。
