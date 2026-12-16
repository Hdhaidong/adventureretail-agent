# OpenWorker 制度对齐落地映射 v1 —— pi-kernel 底座

- 文档日期：2026-10-20
- 状态：**已落地并全量验证**（P1–P4 四项制度全部收口，全量基线 302 → 317 无回退）
- 调研方法：**REA on OpenWorker** —— shipped-artifact（PYZ TOC 明文模块名）+ runtime-evidence（uvicorn 路由表 / WS 工作根 / 运行数据目录）+ persona 逐字原文；**非反编译**
- 载体：全部落在 `pi-kernel` 底座（durable 层），**不含任何业务模块**（纯底座红线）；CRM 等业务能力后续以插件/能力下发叠加
- 对齐对象：OpenWorker persona 协作制度（coworker 一族）

---

## 〇、总览：四项制度 × 落地状态

| # | OpenWorker 制度 | 证据来源 | pi-kernel 落地模块 | 提交 | 状态 |
|---|----------------|---------|-------------------|------|------|
| P1 | 任务清单 / 拆解 / 目标（Progress 面板唯一渲染源） | `personas/builtin/ops.md:38` | `durable/progress-list.ts` | `78200c8` | ✅ 已收口 |
| P2 | 无人值守 / 不打断（会话级抑制 ask_user） | worker 硬规则 + `unattended.json` | `durable/request-broker.ts` | `78200c8` | ✅ 已收口 |
| P3 | 会话级沙箱授权分级（roots / readonly / overrides） | PYZ `coworker.roots` 一族 + REST 路由 + WS 工作根 | `durable/session-roots.ts` | `81ede82` | ✅ 已收口 |
| P4 | 协作工作板 + 日志 + 自唤醒（teams / journal / selfwake） | PYZ `coworker.teams*` / `coworker.selfwake` + persona 逐字 | `durable/collab-board.ts` | `be72cf9` | ✅ 已收口 |

**基线推进**：302 →（P1+P2，`78200c8`）310 →（P3，`81ede82`）313 →（P4，`be72cf9`）317，全程无回退。

**统一设计范式（四模块共用）**：

1. **append-only JSONL 持久化**：事件先落盘（`mkdirSync` + `appendFileSync`）→ 重启逐行回读重建内存态 → 半行 / 坏行 / 整文件读失败跳过不阻断启动（对齐 draft-gate / task-queue 容错范式）。
2. **零新传输代码**：模块 `onEvent` → `capability.dataBus.publish('<topic>', event)` → `projections.ts` 的 `dataBus.subscribe('*')` → SSE 直达 renderer。
3. **扩权红线同向（与 PK-1 审批闸门一致）**：**AI 不得自行扩权 / 自办**。写开关（授权、核准、复核、策略变更、开关）仅宿主 / UI 可写，**不作模型工具**；模型只读面仅暴露「查看 / 判定」类工具。
4. **底座零业务红线**：所有业务语义（清单内容、日志正文、根目录落点、工作项）由调用方注入，底座只做状态机 + 校验 + 持久化 + 投影。

---

## 一、P1 —— 任务清单 / 拆解 / 目标

**落地**：`durable/progress-list.ts`（`78200c8`）

**OpenWorker 证据（persona 逐字）**：

> `personas/builtin/ops.md:38` —— "ALWAYS begin a task that involves tools with **todo_write** (even a short 2-4 item plan): **the Progress panel the user watches is rendered from it**. Keep **exactly one item in_progress** and update statuses as you finish each step."
> 同族：`cloud-posture/manifest.md:41`、`dep-audit/manifest.md:39`、`security/manifest.md:42`。

**三要素语义映射**：

| OpenWorker 语义 | pi-kernel 落地 |
|----------------|---------------|
| 任务拆解（一次 todo_write 提交整份待办） | `todo_write` 模型工具，一次**全量覆盖**整份清单（对齐「每轮重写」） |
| 清单（三态 pending / in_progress / done） | `ProgressStatus` 三态 + 硬红线「**至多一个 in_progress**」（校验抛错） |
| 目标（Progress 面板标题） | 顶层 `goal` 字段随清单持久化 —— **pi-kernel 自行设计**（见下「负面结论」） |

**负面结论（如实记录）**：OpenWorker persona 层对 `goal` / `objective` **零命中**，无显式目标概念。本字段为 pi-kernel 自行设计：挂载当前轮次目标，仅**供 Progress 面板标题渲染**，不参与任何业务语义。

**收敛边界**：与 `task-queue`（跨重启定时任务）严格区分 —— 本模块为**轮次内 Progress 清单**，不承担排程 / 到期 / 重试语义。

---

## 二、P2 —— 无人值守 / 不打断

**落地**：`durable/request-broker.ts`（`78200c8`）

**OpenWorker 证据**：

- worker 层**硬规则「never use ask_user」**：长任务不向用户提问，避免反复打断；
- 运行数据 `<coworker>/unattended.json` = `{"a14751c4-c4":true,"ddf2ba2c-558":true}` —— **按会话 ID 的布尔映射**：开启 = 该会话进入无人值守，助手不再提问，改为记录并继续；
- 用户痛点确认：「**不要一直输入**」= ask_user 打断过多，需抑制。

**设计映射**：

| OpenWorker 语义 | pi-kernel 落地 |
|----------------|---------------|
| 三类问询中断 | 三类请求闸门：`question` / `plan` / `directory` |
| 状态机 | `pending → approved \| denied \| auto`（terminal）；`auto` = 无人值守会话下自动降级（记录原因，**不阻塞**） |
| 会话级开关落盘格式 | `unattended.json` 与 OpenWorker **格式一致**（`{"<id>":true}`），落盘 / 回读对齐 message-gateway 水位线范式 |
| 读失败安全优先 | 坏文件 / 读失败按「**全关**」启动（默认不抑制打断，安全优先） |
| 不阻塞保证 | `unattended=true` 时 `request()` **立即返回 auto**，绝不等待人工 |
| 开关写红线 | 开关写操作**仅宿主 / UI**（不作模型工具），AI 不得自行关闭打断 |

**与 PK-1 分工**：`draft-gate` 管「**对外消息**」，`request-broker` 管「**对用户的问询中断**」—— 两条链路互补不重叠。

---

## 三、P3 —— 会话级沙箱授权分级

**落地**：`durable/session-roots.ts`（`81ede82`）

**OpenWorker 证据（shipped-artifact + runtime-evidence）**：

- PYZ TOC 明文模块名：`coworker.roots` / `coworker.permissions` / `coworker.readonly` / `coworker.overrides`；
- uvicorn 运行日志路由表：`GET /v1/sessions/{id}/roots → HTTP/1.1 200 OK`（会话可用根目录集投影）；
- WS 工作根：`?workspace=E:\{session_id}` —— **每会话独立根目录，会话之间互不越界**（沙箱即会话边界）。

**设计映射**：

| OpenWorker 语义 | pi-kernel 落地 |
|----------------|---------------|
| 会话根集 | 隐式 `workspace` 根（每会话一个，缺省 `<stateDir>/workspace/<sessionId>`）+ 显式 `extra` 根（宿主 / UI 授权追加） |
| 访问级别 | 两级 `read \| write`（最小权限）；`workspace` 缺省 `read\|write`，可 `setWorkspaceAccess` 降级为 `read`（对齐 `coworker.readonly`：整根只读） |
| 最长前缀命中 | `check(sessionId, path)`：路径归一化（反斜杠 → 正斜杠、折叠重复斜杠、去尾斜杠）+ **最长前缀匹配**（更具体的根覆盖更宽的根，对齐 `coworker.overrides`）；越界 = `null` |
| 持久化 | append-only 落 `roots.jsonl`（`root.granted` / `root.revoked` / `root.workspace_access`）；`workspace` 根为**派生量不落盘** |
| 扩权红线 | `grant` / `revoke` / `setWorkspaceAccess` **仅宿主 / UI**；模型工具**仅 `roots_list` / `roots_check` 两个只读工具**（对齐 `coworker.permissions` 分级查询） |

---

## 四、P4 —— 协作工作板 + 日志 + 自唤醒

**落地**：`durable/collab-board.ts`（`be72cf9`）

**OpenWorker 证据（persona 逐字 / PYZ 模块名）**：

- **journal**（PYZ `coworker.teams.journal`）——
  `swe-worker/manifest.md:30-31`："Journal as you go (**journal_append**): findings, evidence, decisions — with **file:line refs and entities**. Your transcript is disposable; the journal is what survives to…"（kind = `evidence \| decision \| finding`）；
  `swe-lead/manifest.md:66-67`："Journal decisions as you make them (journal_append, kind=decision) — the next lead reads the journal, not your transcript."；
  `devsecops-lead/manifest.md:17`："findings and evidence live in the JOURNAL, board comments carry refs to them. **Cases outlive boards**"。
- **board**（PYZ `coworker.teams*`）——
  `swe-lead/manifest.md:14`："decomposes work onto a board, staffs a team of worker coworkers, assigns items, and verifies results at review."；
  `:17-19`："The board is the **shared ground truth**; your context window is disposable, the board is not." / "board is **per-PROJECT and outlives sessions**"；
  `:32`："**propose_work_items**（works in any mode; **approval creates the items** on the board）"；
  `:48-51`："To hold an item back from claiming, **assign it to yourself**; to turn claiming off board-wide, **set the claim policy to lead-only**."；
  `posture-worker/manifest.md:31-33,37`："Journal EVERYTHING that matters … Board comments carry **REFS** to journal entries. … **You NEVER mark your own work done**."
- **selfwake**（PYZ `coworker.selfwake`）——
  `swe-lead/manifest.md:69-71`："call **sleep_for**: start at **3–5 minutes**; when a wake finds nothing changed, **double the interval**（**cap ~20 minutes**）; tighten back when things get hot. Your timer wakes arrive with a **board digest**"；
  `devops-lead/manifest.md:44-46`："Cadence via sleep_for: sweep every **10 minutes** when something is open or hot; back off … **Never end a wake without a timer set**. Quiet sweeps cost the user nothing"。

**三制度映射**：

### 4.1 board —— 工作项状态机 + 两条同向红线

生命周期：`propose`（提议）→ `approve`（宿主核准建项）→ `claim`（认领）→ `submit`（交复核）→ `verify`（宿主复核落定）。

- **红线①「approval creates the items」**：`propose` 只落 `proposed`，**不直接建可认领项**；`approveProposals` 才转 `open`。
- **红线②「You NEVER mark your own work done」**：模型工具 `board_submit` 仅能把项推到 `review`，**`done` 只能由宿主 `verifyItem` 落定**；且**自评**（`by === claimedBy/proposedBy`）一律拒绝（抛「不得自评完成」）。
- **认领策略**：`claim-policy` = `open \| lead-only`；`lead-only` 下 worker 拒（对齐 "set the claim policy to lead-only"）。
- **指派保留认领权**：`assign(id, assignee)` —— 指派给他人的项他人不可认领（对齐 "To hold an item back from claiming, assign it to yourself"）。
- **终态**：`done` / `dropped` 不可再动。

### 4.2 journal —— 独立于 transcript

- `journalAppend(boardId, kind, text, refs[], by)`，kind = `evidence \| decision \| finding` + **refs（file:line 引用 / 实体）**；
- append-only 落 `collab.jsonl`，重启逐行回读 —— **transcript 可丢弃，journal 存活**（对齐 "transcript is disposable; the journal is what survives"）。

### 4.3 selfwake —— 节拍自调

- `sleepFor(sessionId, boardId, minutes)` 记录下次唤醒（`intervalMin = min(max(mins,1), maxIntervalMin)`，缺省 `max = 20`、`base = 3`）；
- `wake(sessionId, boardId)` 计算 board **digest** 并与上次比对：**有变化 → 收紧回基准（3 分钟）**；**无变化 → 间隔翻倍（封顶 20 分钟）**；
- 底座只发 `selfwake.fired`（**携带 digest**）事件，唤醒后做什么由宿主 / 插件决定（零业务）；宿主可在收到事件后重新 `sleep_for`（对齐 "never end a wake without a timer set"）。

**接线（选项 A 唯一装配处 `cli/cli-app.ts`）**：

- 装配 `collabBoard.extension` + `onEvent` 桥 `dataBus` topic `'collab.board'`；
- 投影 5 端点：`GET /api/collab/boards/:id`、`GET /api/collab/selfwake?sessionId=`、`PUT /api/collab/boards/:id/claim-policy`、`POST /api/collab/boards/:id/approve`、`POST /api/collab/items/:id/verify`（未装配 = 诚实降级 / 501）；
- **模型工具只读面六件套**：`journal_append` / `board_propose` / `board_claim` / `board_submit` / `board_view` / `sleep_for`；**核准 / 复核 / 认领策略写不在其中**（宿主红线）。

---

## 五、未落地 / 差异清单（如实记录）

| 项 | OpenWorker 语义 | pi-kernel 现状 | 处置 |
|----|----------------|---------------|------|
| 审批分级 | 读 / 检索 / 任务清单**全免审**，写 / 执行**强制审批** | P1 只读面（`progress.read`）+ PK-1 审批闸门已具备写 / 执行审批 | 已覆盖（等价映射） |
| `propose_plan` / `request_directory` 独立闸门 | 计划确认 / 目录授权独立闸门 | 已由 P2 请求闸门 `plan` / `directory` 两 kind 覆盖 | 已覆盖 |
| compaction 机制 | 上下文压缩 | pi-kernel 未落码 | 待评估（后续批次） |
| builder 不自评 | "You NEVER mark your own work done" | P4 `verifyItem` 自评红线**已落码** | 已覆盖 |
| journal 跨窗口续接 | journal 存活于 transcript 之外 | P4 journal append-only + 重启回读**已落码** | 已覆盖 |

> 注：`qode`（云端版）与 `Knocket` 仅做洞察归档，**不落码**到 pi-kernel（与本文档同口径）。

---

## 六、里程碑与提交索引

| 里程碑 | 内容 | 提交 | 基线 |
|--------|------|------|------|
| P1 + P2 | Progress 清单 + 请求闸门两底座模块装配 / 投影 / 测试收口 | `78200c8` | 302 → 310 |
| P3 | 会话级沙箱授权分级（roots 投影 / 装配 / 测试收口） | `81ede82` | 310 → 313 |
| P4 | 协作工作板（journal / board / selfwake 收口） | `be72cf9` | 313 → 317 |

**验证口径（每次收口必走）**：selftest 新增 → `npm test` 全量基线不回退 → `npm run typecheck` 退出码 0 → `git commit -F` 消息文件。

**全量基线构成（317）**：selftest 129 + durable 65 + capabilities 10 + data-delivery 10 + integration 7 + parity-t43 16 + crm 66 + dualform 14。

---

## 七、证据可信度说明

- **逐字 persona 原文**（journal / board / selfwake / todo / 不打断）：最高可信 —— 为 OpenWorker 出厂文本，直接引用；
- **PYZ TOC 明文模块名**（`coworker.roots` 一族、`coworker.teams*`、`coworker.selfwake`、`coworker.teams.journal`）：shipped-artifact 证据，模块边界可信；
- **runtime-evidence**（uvicorn 路由表 `GET /v1/sessions/{id}/roots`、WS `?workspace=E:\{session_id}`、`unattended.json` 运行数据）：行为契约证据；
- **未采用**：PyInstaller 解包 / 反编译路径（成本高，运行时证据已足够推导设计）。
