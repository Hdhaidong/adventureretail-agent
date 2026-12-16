# PI 路线 v1.1.0 · 技术实现台账（2026-10-23）

> 范围：`D:\Hdhaidong-dev\pi-kernel`（PI 路线 = pi-mono code 模式）
> 口径：只列**已落码并有自测**的实现；未发布项单独标注。

## 1. 版本与发布状态

| 项 | 值 |
|---|---|
| package version | `1.1.0` |
| CHANGELOG | 有 `v1.1.0 — 2026-10-23` |
| 最新 Git tag | `v1.0.0`（**缺 v1.1.0**） |
| 分支 | `adventure-brand-agent`（非 main） |
| 远端 | `Hdhaidong/pi-kernel` 已推送至 `b1fa34b` |
| 分发产物 | 无（未 `npm pack`/未打 Release） |
| 判定 | **源码完成、未正式发布** |

## 2. 模块与代码量（行）

### 底座 `durable/`

| 模块 | 行 | 职责 |
|---|---:|---|
| `app.ts` | 112 | durable 装配（Harness/Model/Registry） |
| `task-queue.ts` | 753 | 任务队列：cron/补跑/认领/失败隔离 |
| `message-gateway.ts` | 431 | 消息网关：三平台/收件箱/水位线/**入站附件落盘** |
| `draft-gate.ts` | 426 | 外发草稿闸门（AI 仅草稿） |
| `projections.ts` | 1364 | 面板静态托管 + 30+ `/api` 投影 + SSE |
| `compaction.ts` | 857 | 上下文压缩（outbound 视图） |
| `collab-board.ts` | 658 | 协作板/journal/自唤醒 |
| `data-delivery.ts` + `datastore.ts` | 648 | 数据下达 + 本地仓 |
| `session-roots.ts` | 303 | 会话沙箱授权分级 |
| `request-broker.ts` | 279 | 请求闸门/无人值守 |
| `progress-list.ts` | 220 | Progress 清单 |
| `business-registry.ts` | 219 | 业务清单 |
| `connections-registry.ts` | 236 | 连接 + 健康巡检 |
| `knowledge-pack.ts` | 281 | 知识包（版本/完整性/检索） |
| `notification-center.ts` | 235 | 站内信持久化 / 系统通知瞬时 |
| `persona.ts` | 155 | Persona 硬规则 |
| `escalation.ts` / `autonomy.ts` | 240 | 升级 / 自治三档 |

### 入口与业务插件

| 模块 | 行 | 职责 |
|---|---:|---|
| `cli/cli-app.ts` | 568 | 唯一装配处（code 形态） |
| `cli/cli-main.ts` | 120 | REPL 入口 |
| `cli/slash.ts` | 338 | 15 条斜杠命令 |
| `mic-plugin/store.mjs` | 498 | MIC 领域数据（产品/询盘/供应商/寻源/异常） |
| `mic-plugin/tools.mjs` | 289 | 19 个 MIC 工具 |
| `mic-plugin/durable.ts` | 113 | DSL→TypeBox，注册 Extension |
| `dsh-plugin/index.mjs` | 243 | DSH Cordis 适配（23 工具/审批/面板） |
| `dsh-plugin/ops.mjs` | 118 | DSH 侧业务清单/连接 |
| `panel/pi-web.js` | 2157 | 面板（业务清单/连接/网关/任务/审批/CRM） |
| `panel/index.html` | 424 | 面板外壳 |

## 3. 工具面（约 56 个）

| 类别 | 工具 |
|---|---|
| 任务 | `task_create/list/cancel/run/claim` |
| 消息网关 | `channel_list/history/send/inbox_list/reply` |
| 清单/请求 | `todo_write/todo_list`、`request_ask/request_list` |
| 协作 | `board_view/propose/claim/submit`、`journal_append`、`sleep_for` |
| 审批/升级 | `draft_list/show/scan`、`escalate` |
| 数据下达 | `data_manifest_check`、`data_sync`、`data_meta_list/read` |
| 压缩/根 | `compaction_status`、`roots_list/check` |
| 业务清单/连接 | `business_list`、`connection_list` |
| 知识包 | `knowledge_list/search/read` |
| 通知/Persona | `notification_list`、`persona_list` |
| MIC（19） | `mic_product_*` 6、`mic_inquiry_*` 5、`mic_supplier_*` 3、`mic_rfq_*` 4、`mic_daily_brief` |

写操作（约 20 个）全部经 `tools/pre-execute` 审批闸门；读工具免审。

## 4. API 面（projections.ts）

- 会话/任务：`GET /api/tasks`、`POST /api/tasks`（频道→任务）、`/api/sessions`、`/api/overview`
- 频道：`GET /api/channels`、`/api/channels/:id/history`、`POST /api/channels/:id/message`（含附件）
- 草稿/审批：`/api/drafts`、`/api/drafts/templates`、`/api/approval`
- 底座：`/api/businesses`、`/api/connections`（GET/POST）、`/api/notifications`（GET/POST、`:id/read`、`read-all`）、`/api/persona`（GET/PUT）、`/api/knowledge`（包/检索/条目）
- 进度/请求/根/协作/压缩/数据：`/api/progress`、`/api/requests`、`/api/sessions/:id/roots`、`/api/collab/*`、`/api/compaction`、`/api/data/sources`
- CRM（插件）：`/api/crm/*`（stats/clients/tasks/brief/agents/alerts/settings/cockpit）
- 事件：`GET /events`（SSE）

## 5. 持久化格式

| 文件 | 内容 |
|---|---|
| `conversations/` | pi-durable rollout（JSONL，断点续跑） |
| `tasks.jsonl` | 任务事件流 |
| `messages.jsonl` + `channel-read.json` | 网关消息/水位线 |
| `inbox/<channel>/<date>/` | 入站附件原始字节（jsonl 只存路径/大小/mime） |
| `business.jsonl` / `connections.jsonl` | 业务清单/连接事件流 |
| `notifications.jsonl` | 站内信（已读状态） |
| `persona.json` | 当前 persona |
| `knowledge/<pack>/` | 知识包（manifest + Markdown） |

## 6. 质量验证

- `npm test`：17 套全绿
  - 既有 8 套（selftest/durable/capabilities/data-delivery/integration/parity-t43/crm/dualform）基线 310 断言
  - 新增 10 套：business 24 / connections 20 / channel-task 18 / mic 18 / cli-slash 23 / dsh 18 / knowledge 14 / notifications 21 / persona 12 / base-api 12 = **180 断言**
  - 合计 **490 断言**
- `npm run typecheck`：0 错误（Node 堆 6144MB）
- 任务书/进度：**33/33 ☑**（A–J 阶段）

## 7. 未实现 / 缺口

| 缺口 | 说明 |
|---|---|
| 未发布 | 无 v1.1.0 tag / GitHub Release / 分发产物 |
| 面板未接新底座 | 知识包/站内信/Persona 只有 API 与 CLI，无面板视图 |
| DSH 未对齐 | dsh-plugin 未接知识包/通知/Persona 与面板四件套 |
| 工作区 WIP | `test/selftest-durable.ts`、`durable/compaction.ts`、`shein-pattern-plugin/` 未提交 |
| 依赖浮动 | `@earendil-works/* ^1.3.0`，发布记录需写 lock 实际版本 |
| 磁盘 | C/D 各剩约 4.6GB，`tsc` 需加堆 |

## 8. 提交记录（PI 路线近期）

```
b1fa34b feat(api): persona/知识包控制台 API + typecheck 堆调整 + 12 断言
5427413 feat(persona): Persona 硬规则底座 + 12 断言
07eba99 feat(notifications): 站内信/系统通知分离 + 21 断言
97cb2c6 feat(knowledge): 知识包底座 + 平台知识包 + /knowledge
c3f0297 feat(gateway): 入站附件模型
884b987 feat(gateway): 网关入/出/未读统计 + 收发端点
82fe543 refactor(panel): 消息频道正名消息网关
800975c refactor: 底座默认非业务化
52767aa feat(dsh): DSH 路线适配
d799098 v1.1.0: PI code 模式底座补全 + MIC 业务插件
```
