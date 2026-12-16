# 纯 Agent 功能清单 v1（2026-10-23）

> 口径：**纯 Agent = 不含任何平台业务字段的 agent 底座能力**。业务（中国制造网/CRM/零售）只作为实例叠加。
> 归属：pi-kernel 底座（`D:\Hdhaidong-dev\pi-kernel`）· 标准仓档案：`standard-library/projects/pi-kernel-v2/`
> 状态标记：✅ 已落码并自测 · 🟡 部分（有端点/有模块但缺一项） · ⬜ 未开始

## A. 纯 Agent 底座能力（本清单的主体）

### A1. 会话与运行时
| # | 功能 | 验收口径 | 状态 | 落点 |
|---|---|---|---|---|
| 1 | 多轮会话 / 工具调用循环 | 一轮内可多次调用工具并回喂模型 | ✅ | `durable/app.ts` + core |
| 2 | 落盘续跑 / 幂等 | 进程重启后会话与在途请求可恢复、requestId 不重复执行 | ✅ | `durable/app.ts`（pi-durable） |
| 3 | 上下文压缩 | 超预算折叠旧段、逐字尾段保留、canonical 不改 | ✅ | `durable/compaction.ts` |
| 4 | 模型接入（BYO / faux） | OpenAI 兼容端点可配；无模型时 faux 可启动 | ✅ | `durable/app.ts` |

### A2. 工具与治理
| # | 功能 | 验收口径 | 状态 | 落点 |
|---|---|---|---|---|
| 5 | 工具注册 + 单一咽喉点 | 所有工具经统一执行入口；读写分层 | ✅ | `durable/app.ts` registry |
| 6 | 审批闸门 | 写工具需人工确认；headless 默认拒绝 | ✅ | `extensions/approval-audit.ts` |
| 7 | 自治三档 | observe 拒写 / draft 审批 / act 免审留痕 | ✅ | `durable/autonomy.ts` |
| 8 | 审计留痕 | 每次调用/审批决定可回放 | ✅ | `extensions/approval-audit.ts` |
| 9 | 能力计量 | 请求/token/成本/预算投影 | ✅ | `extensions/capability-runtime.ts` |

### A3. 任务与协作
| # | 功能 | 验收口径 | 状态 | 落点 |
|---|---|---|---|---|
| 10 | 任务队列 | cron / 补跑 / 手动 / 失败隔离 / 认领 | ✅ | `durable/task-queue.ts` |
| 11 | 任务清单（Progress） | 三态、至多一个 in_progress、面板同源 | ✅ | `durable/progress-list.ts` |
| 12 | 请求闸门 / 无人值守 | question/plan/directory；无人值守自动降级 | ✅ | `durable/request-broker.ts` |
| 13 | 协作工作板 + journal + 自唤醒 | propose→approve→claim→submit→verify；journal 存活 | ✅ | `durable/collab-board.ts` |
| 14 | 升级（Escalation） | 双触发不中断 + 双向通知 | ✅ | `durable/escalation.ts` |

### A4. 消息网关
| # | 功能 | 验收口径 | 状态 | 落点 |
|---|---|---|---|---|
| 15 | 频道目录 + 收件箱 | 多平台（WhatsApp/企微/Slack mock）归一信封、消息幂等 | ✅ | `durable/message-gateway.ts` |
| 16 | 未读 / 历史 / 回复 | 未读计数、历史查询、按通道回发 | ✅ | 同上 + 草稿闸门 |
| 17 | 外发审批（草稿闸门） | 对外消息先生成待审草稿，人工确认后投递 | ✅ | `durable/draft-gate.ts` |

### A5. 连接（账号 / 渠道 / 数据源）
| # | 功能 | 验收口径 | 状态 | 落点 |
|---|---|---|---|---|
| 18 | 连接登记 | 名称/类型/账号（脱敏）/状态（已连接·待授权·异常·未配置）/健康/作用域 | ✅ | `durable/connections-registry.ts` |
| 19 | 连接健康巡检 | 最近检查时间、异常计数、面板预警 | ✅ | 同上 |
| 20 | 连接只读投影 | `GET/POST /api/connections` + 面板「连接」视图；写仅宿主/UI | ✅ | `durable/projections.ts` + `panel/` |

### A6. 业务清单（今天已补）
| # | 功能 | 验收口径 | 状态 | 落点 |
|---|---|---|---|---|
| 21 | 业务线登记 | 名称/领域/状态（经营中·暂停·筹备中）/阶段/主责/KPI | ✅ | `durable/business-registry.ts` |
| 22 | 业务清单投影 | `/api/businesses` + 面板「业务清单」视图 + SSE | ✅ | `durable/projections.ts` + `panel/` |
| 23 | 只读工具 | 模型仅持 `business_list`，写仅宿主/UI | ✅ | 同上 |

### A7. 控制台
| # | 功能 | 验收口径 | 状态 | 落点 |
|---|---|---|---|---|
| 24 | 只读投影面板 | 概览/任务/频道/审批/业务清单/连接/设置 | ✅ | `panel/` |
| 25 | SSE 实时刷新 | 事件总线 → `/events` → 面板 | ✅ | `durable/projections.ts` |
| 26 | 鉴权 | Bearer token（可选） | ✅ | 同上 |

## B. 定制 Agent 能力（叠加在 A 之上，不含在「纯 Agent」口径内）

| # | 功能 | 状态 | 落点 |
|---|---|---|---|
| B1 | 业务清单实例 | ⬜ 默认不登记（非业务化）；按需宿主显式登记 | `business-registry` 调用方 |
| B2 | 产品/询盘/供应商/寻源四条管线 | ✅ 已迁入本仓（`mic-plugin/`，19 工具） | `mic-plugin/store.mjs` + `tools.mjs` + `durable.ts` |
| B3 | 六类异常 + 简报 | ✅ 已迁入（19 项断言） | `mic-plugin/store.mjs` |
| B4 | 消息网关/任务/连接实例化 | 🟡 底座四件套已就绪，MIC 域面板待接 | `mic-plugin/` + `panel/` |

## C. 本期开发顺序（承接本清单）

1. ✅ **A5 连接底座模块**（`connections-registry.ts`）：实体 + append-only + 只读工具 + 投影 + 面板视图 + 自测（已完成，20 项断言）；
2. ✅ 面板「连接」Tab 接入（与业务清单同形态的卡片）；
3. ✅ 回归：`test/selftest-connections.ts` 20 项全绿，`tsc --noEmit` 0 错误；
4. 之后再把 B2/B3 的定制 agent 迁入本仓（下一步）。

## D. 红线（所有实现必须满足）

1. 底座零业务：连接/业务清单只存状态，不解释业务语义；内容由宿主/插件注入。
2. 写仅宿主/UI：连接与业务清单的增删改**不作模型工具**；模型只读。
3. append-only：事件先落盘，重启逐行回读；半行/坏行跳过。
4. 面板只读：一切渲染来自 `/api` 投影与 SSE，前端不持有状态；动态内容 `textContent`。

## E. PI code 模式命令面（PI 路线 = pi-mono code 模式）

| 命令 | 能力 | 验证 |
|---|---|---|
| `/business` | 业务清单（业务线/状态/阶段/主责/KPI） | selftest-cli-slash 13/13 |
| `/connections` | 连接（账号/渠道/数据源状态 + 健康度） | 同上 |
| `/mic` | 中国制造网简报（四管线 + 六类异常 + 预警） | 同上 |
| `/task new <频道> <标题>` | 从 WhatsApp/企业微信/Slack 建任务 | selftest-cli-slash 19/19 |
| `/task [list]` | 任务队列（含频道来源标记） | 同上 |
| `/channels` `/tasks` `/tools` | 渠道目录 / 任务队列 / 工具清单 | 既有 |

运行：`npm run cli`（默认非业务化底座）；业务插件：`AR_CRM=1` / `AR_MIC=1`。
底座：pi-mono v1.3.0（`@earendil-works/pi-durable` / `pi-ai` / `chord`），WebUI 面板只是同一装配的附带投影。