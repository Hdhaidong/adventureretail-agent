# ⚠️ 修订记录（2026-12-16）：星轨证据复活并重新归属（GitHub API 实测）

> 2026-12-09 作废令**对了一半**：「OpenWorker」这个名字确实查无此仓（**名字作废维持**）；
> 但当年那批证据**本身真实**——经 GitHub API 实测（2026-12-16），与 `maomaochong-ai/open-astravia`（Astravia/星轨，astravia.dev，68★，Apache-2.0）逐一对上：
> - `packages/agent/package.json`：`@astravia/agent-core`，**`author: Mario Zechner`**，**`repository.url = git+https://github.com/badlogic/pi-mono.git`（directory: packages/agent）** —— vendored pi-mono 实锤；
> - `packages/runtime-desktop/package.json`：依赖 `@astravia/coding-agent + runtime-core + runtime-mcp + runtime-storage + runtime-ssh + ssh-transport + runtime-tools + runtime-node + ai` —— 高层 coding-agent 宿主路线实锤；
> - 29 包结构（runtime-* ×9 / theme-ui / theme-sdk / capability-* / remote-desktop / ssh-transport / skill-presets / agent-team）与本文 §五 旧证据路径逐项对应。
>
> **处置**：本文所有「星轨 OpenWorker」字样一律读作 **Astravia（open-astravia）**，「对星轨」各列恢复有效（含 §一 宿主分层对比、§2.4–2.8 各维）；§五 证据索引的路径归属改注 open-astravia。星数更新 62 → 68（2026-12-16 实测）。
> 引用纪律：对外与文档引用一律用「Astravia（open-astravia）」，禁用「OpenWorker」。
>
> **对比集收缩（2026-12-16，host 决策）**：`different-ai/openwork` **移出对比集**——opencode 系（非 pi 路线），且吴恩达系对标主体以本号 `andrewyng/openworker` 为准。ADR 0002 附「OpenWork 42 包实证与对齐策略」**降级为历史依据**（沙箱抽象/documents+artifacts/SDK 三件已吸收进 v2.2.0），不再作为常设对标基准。
> **现行对比集（2026-12-16 起）**：pi（上游底座）· **OpenWorker**（andrewyng/openworker，吴恩达本号，桌面/长任务对标）· **Astravia**（open-astravia，pi-mono 系宿主/面板规格对标）· **Codex**（openai/codex，138.7K★，Rust，Apache-2.0——**架构/沙箱对标**：会话/上下文/模型客户端/执行策略四层已按 codex-rs 模式吸收（README 设计原则表实证），OS 级沙箱（Seatbelt/Landlock syscall 强制）为 pi-kernel 差距 #2，专座 docs/architecture-vs-codex.svg）· Muse（长任务，闭源，仅 UX 口径）· Monid（工具/数据层）。
>
> **闭源商用基准入驻（2026-12-16，host 决策）**：**ChatGPT 桌面版**（OpenAI）· **Claude 桌面版**（Anthropic）。闭源产品**仅作交互/产品模式层参照**（引导/安装器/面板——v2.1.0 已按 ChatGPT 桌面版对齐此三处），不做源码级/功能清单对比（无清单可核对）。**Claude 桌面版另具语义基准意义：MCP 协议由 Anthropic 提出，Claude Desktop 为首发宿主应用**（anthropic.com/news/model-context-protocol，2026-12-16 实测；全部 Claude.ai 套餐可在桌面版连 MCP server；首发预置 server：Google Drive/Slack/GitHub/Git/Postgres/Puppeteer）——pi-kernel 的 MCP 接入（stdio 传输 + mcp_list/discover/call 工具面）与之同协议语义。

# ⚠️ 修订记录（2026-12-09）：竞品身份修正

> 本报告（v1, 2026-10-28）中「星轨 OpenWorker」的身份与详细证据（`runtime-desktop` / `theme-ui` / `im-gateway` / `ssh-helper` / `ADR 0049` 等）**无法在公开仓库验证，属记混/虚构，予以作废**。
> 以下为 GitHub API + 官网实证的真实竞品（2026-12-09 核实）。
> （2026-12-16 修订：本条对证据的作废判得过宽——证据真实、归属为 open-astravia，见上方 2026-12-16 修订；本条仅「OpenWorker」名字作废部分维持。）

## 真实竞品（实证）

| 竞品 | 仓库 / 官网 | 星数 | 定位 | 与我的关系 |
|---|---|---|---|---|
| **pi** | `earendil-works/pi`（原 badlogic/pi-mono） | 126K | 官方底座（packages: agent / ai / chord / codemode / coding-agent / durable / env / evals / mcp / schema / telemetry / tui） | ✅ 我在用它（`@earendil-works/pi-ai` / `pi-durable` / `chord`） |
| **Muse（Meta）** | `muse.ai`（官方非开源主仓；开源生态 nanoMuse 4.3K / muse4ai 2.3K / muse2api 2K / MimiClaw 5.9K） | 大厂 | 个人 agent（computer-use：手机屏+电脑当手，跨平台 Android/iOS/Win/mac/Linux/浏览器，Muse Code + Muse Spark） | 🎯 计算机操作对标 |
| **OpenWork** | `different-ai/openwork`（openworklabs.com） | 24.8K（2026-12-16 实测） | 「Claude Cowork 开源替代」，opencode 驱动，桌面 app + MCP + ollama + 自托管；用户确认系**吴恩达（Andrew Ng）相关** | 🎯 主要桌面对标 |
| **OpenWorker（吴恩达本号）** | `andrewyng/openworker`（openworker.com） | 23.7K（2026-12-16 实测，2026-07 创建 5 个月即此数） | 「Andrew Ng's open-source AI coworker」（Rust，MIT，3.4K forks）；与 OpenWork **并存**（两仓 2026-12-16 同日活跃，「取代」论据不足），吴恩达系对标主体以本号为准；v2.1.0 对齐记分中的「OpenWorkers」即指此系（openworkers org 另有 runner/runtime-v8/infra） | 🎯 桌面对标（与 OpenWork 并列） |
| **Monid** | `monid-ai/monid`（monid.ai） | 6.8K | 「OpenRouter for agent tools」——数百数据/AI 端点一个 key 一个余额按次付费，CLI / MCP 接入（web 抓取、社媒含中文平台、公司/人物 enrichment、电商价格、地图评价、金融链上、生图音视频） | 🎯 **工具/数据层对标**（补我 20 角色缺的数据工具） |
| **Astravia（星轨）** | `maomaochong-ai/open-astravia`（astravia.dev） | 68（2026-12-16 实测） | 本地优先 AI 智能体（MCP/技能/插件/工作流/知识库/数据库/桌面，bun+turborepo monorepo）；**pi-mono vendored 路线**（agent 包 repo 指向 badlogic/pi-mono，author Mario Zechner；runtime-desktop 组合 coding-agent 高层宿主） | 🟡 思路借鉴（本地优先/MCP/插件市场/自带密钥）+ 面板导航规格对齐（theme-sdk/sidebar）+ 宿主分层对比对象（旧「星轨 OpenWorker」证据的真实归属） |

## 我的差异化定位（2026-12-09）

**不做通用 agent（Muse/OpenWork 已占），做电商运营专用 agent。**

- **优势**：20 角色 + Agent Mesh · 治理领先（审批/草稿/自治三级/成本护栏）· computer-use（browser.ts/computer.ts）· 自研工具层（MCP 客户端 + 工具发现 + 数据端点，不依赖 Monid）
- **要补**：Muse 的全端 computer-use（手机屏）· OpenWork 的 MCP 生态广度

## 长任务（long-horizon）对比（Muse 核心维度）

Muse（Meta）的长任务 = 持续工作（关 app 也在跑）+ 记忆 + **自进化（Learning on the Job，经验驱动）** + 安全（不可逆操作先问）。

| 维度 | Muse（Meta） | pi-kernel（我） |
|---|---|---|
| 长任务执行 | ✅ 后台持续工作 | ✅ task-queue（schedule/cron/manual + 重开续跑 + 失败隔离 + 崩溃恢复）+ batch-executor |
| 记忆 | ✅ remembers | ✅ session rollout + compaction（超限折叠） |
| 自唤醒 | ✅ | ✅ collab-board sleep_for |
| 安全（不可逆先问） | ✅ | ✅ **领先**（审批/草稿/自治三级/成本护栏） |
| **自进化（经验积累）** | ✅ Learning on the Job | ❌ **缺**（每会话无状态，不积累经验） |

**长任务维度唯一结构性差距 = 自进化**：Muse 有「Learning on the Job（经验驱动自进化）」，pi-kernel 缺「跨会话经验积累/复用」。

## OpenWork 对比维度（任务拆解 + 渠道对接）

| 维度 | OpenWork（吴恩达） | pi-kernel（我） |
|---|---|---|
| 任务拆解 | cowork（拆子任务 + 协作认领） | ✅ progress-list + task-queue + collab-board（propose→approve→claim→submit→verify + PK-8 认领）+ batch-executor |
| 邮件 | 有 | ✅ mailer SMTP 全链 |
| Slack 对接 | ✅ 真实 | ⚠️ message-gateway mock 占位 |
| WhatsApp 对接 | ✅ 真实 | ⚠️ message-gateway mock 占位 |

**差距 = 真实 Slack/WhatsApp 渠道对接**（pi-kernel 的 message-gateway 目前三平台 mock，缺真实 API 接入）。

## 影响

- 原报告所有「星轨 OpenWorker」的详细路径证据（§一「证据」、§五「证据索引」）**作废**，以上表为准。
- 报告结论不变：pi-kernel 在治理/底座机制领先，差距集中在生态/产品化；P0/P1/P2 已在本轮补齐大部分（见 `docs/p0-self-dev-three-v1-20261209.md`）。

---

# pi-kernel 对标星轨 OpenWorker 与官方 pi-mono 差距审计报告

> 版本：v1 · 日期：2026-10-28 · 性质：基于三方本地源码的深度对比审计
>
> 对标对象：
> - **星轨 OpenWorker**：**开源桌面产品，基于官方 pi-mono**（vendor 了 badlogic/pi-mono 的 agent 包，仓库 `apps/desktop` + `packages/*`）
> - **官方 pi-mono**：badlogic/pi-mono 单仓（chord / durable / ai / coding-agent / telemetry）
>
> 范围基线：`docs/openworker-parity-v1-20261020.md` 已收口的 P1–P4 协作制度不在本报告重复，本报告聚焦**能力与工程差距**。Webhook 作为技术手段散见于证据，不独立成维；底座保持零业务。

---

## 〇、总评

**一句话结论：pi-kernel 在治理与底座机制层领先于两个对标对象，差距集中在生态与产品化层；结构性根因只有一个——宿主分层切入点不同；无不可收敛项。**

- 对官方 pi-mono：🟡 **机制领先、生态落后**
- 对星轨 OpenWorker：🟡 **底座等价、产品化落后**

**领先面（两个对标均无等价物）**：

| 机制 | pi-kernel 落点 |
|------|----------------|
| 审批闸门 | draft-gate 草稿闸门 + outbox 投递器 |
| 审计回放 | audit-log 全量 JSONL |
| 读写分级 | session-roots |
| 无人值守抑制 | request-broker unattended 抑制 |
| 成本护栏 | CostLedger + agent_pause 熔断 |
| 多 Agent 治理 | Agent Mesh v0.7（一层嵌套刹车、预算父子组合） |
| 协作制度 | P1–P4 范围收口 |

**落后面**：扩展热加载与契约（chord）、分发（pi install）、RPC+SDK、桌面宿主成套度、批量任务执行器、知识库会话化加工、多供应商 AI、telemetry。

---

## 一、三方定位与分层

| 维度 | 官方 pi-mono | 星轨 OpenWorker | pi-kernel |
|------|--------------|-----------------|-----------|
| 定位 | 生态上游 | **开源桌面产品（基于 pi-mono）** | 自研内核 |
| 宿主切入层 | 全栈 | coding-agent **高层** | pi-durable **低层** |
| 直接继承 | — | RPC / 扩展 / 技能 / pi install 全免费 | 内核 100% 官方源码 + extension 层 |
| 自研集中 | — | runtime-core / 桌面壳 / theme-ui / i18n | durable 新核 / 面板 / 治理机制 |

**证据**：
- 星轨 `packages/runtime-desktop/package.json:21-30`：直接依赖 runtime-core + coding-agent + runtime-mcp + runtime-storage
- 星轨 `packages/agent/package.json:2-47`：@astravia/agent-core 的 repo 指向 badlogic/pi-mono（vendored，开源复用官方源码的直接证据）
- 星轨 `packages/runtime-core/package.json:2-58`：RuntimeHost 自研，导出 `./kernel ./agents ./conversation`
- pi-kernel `README.md:3`：自述从 pi-durable 起步

**结构性结论**：星轨吃官方高层运行时——RPC、扩展、技能、pi install 全部免费继承，自研预算全部花在产品壳（桌面、主题、i18n、业务页）；pi-kernel 从低层起步，高层能力需要逐项自研。三个 🔴（2.1 热加载契约、2.2 RPC+SDK、2.3 分发）全部源于此。

**收敛路径**：
- **A（升宿主）**：宿主升级到 coding-agent（星轨路线），三个 🔴 直接消除；代价是 durable 新核的治理机制要在新宿主上重新桥接
- **B（维持分层）**：维持低层自研，按 P0 三项逐项收敛，保留治理层既有投资

---

## 二、14 维明细

### 2.1 扩展 / 插件运行时 —— 🔴 结构性

**官方 chord**（`packages/chord/src/`）：
- `host.ts:43-105,184-235,406-433`：defineFacet / FacetApi / Host.reload(plugins) 热加载
- `loader.ts:17-67`：nodeLoader，import 带 reload query
- `reload.ts:23-52,118-150,278-345`：reload 契约兼容检查（coverage() / bind()）
- `contract.ts:103-176,219-265`：remote() / local() 版本化契约 + fingerprint
- `state.ts:14-42,404-423`：ReplicatedState
- `link.ts:4-18,105-132` + `json.ts:5-33`：JSON Link RPC + payload 压缩

**pi-kernel**：静态装配。plugin-registry 有本地安装 / 启停，但 import 是静态的，改插件要重启进程。

**评级 🔴**；收敛 P0。

### 2.2 RPC / SDK —— 🔴 结构性

**官方 coding-agent**（`docs/rpc.md:22-56`、`docs/rpc-commands.md:5-40`）：stdin/stdout JSONL，命令集 `prompt / steer / follow_up / abort / clear_queue / new_session`。

**pi-kernel**：仅 OpenAI 兼容网关（model 即 agentId，README:423-450）+ SSE。缺 steer / abort / clear_queue 操控面，外部程序无法精细控制内核会话。

**评级 🔴**；收敛 P0。

### 2.3 分发 —— 🔴 结构性

**官方** `coding-agent/src/package-manager-cli.ts:50-89`：pi install——npm / git / local 三源、managed install root、npm ci。

**pi-kernel**：plugin-registry / skills-registry 仅本地落盘；无源管理、无版本语义、无安装协议。

**评级 🔴**；收敛 P0，协议尽量兼容 pi install（吃官方生态存量）。

### 2.4 宿主形态 —— 🟡 功能性

**星轨**：Electron 桌面壳 + 三伴生服务（`apps/im-gateway`、`apps/remote-relay`、`apps/ssh-helper`）；路由 `renderer/router.tsx:190-196`（/plugins→/abilities 改名即上线，`route-page-loaders.ts` 按需装载）。

**pi-kernel**：Web 面板 8901；**多面板并存**——panel 旧栈（Cordis）/ panel-next / 业务 web / swiftui——维护面过宽。

**评级 🟡**；收敛 P1：panel-next 定于一，其余进弃用路线。

### 2.5 业务视图深度（知识库） —— 🟡 功能性

**星轨**：`apps/desktop/src/main/knowledge/{knowledge-service,processing-session-factory,wiki-ops}.ts`——processing-session 会话化加工管线；theme-ui 有 knowledge / scheduler / batch-tasks / skills 四业务页。但 `packages/runtime-knowledge/package.json:19-25` 仅依赖 yaml——**无 RAG / 向量**。

**pi-kernel**：knowledge-pack（README:458）是静态包，无会话化加工。

**评级 🟡**；收敛 P1：会话化加工管线（processing-session 模式，复用自家 draft-gate 治理反而更优）。

### 2.6 邮件 —— 🟢（治理反超）

**星轨仓库内无 Gmail / SMTP 实现**：
- 仅设置文案：`zh/settings.json:1655-1695`
- mcp-oauth-service 是 MCP 接入不是邮件通道
- 供给靠 ADR 0105 的插件生态承诺（未落地）

**pi-kernel**：draft-gate 已落码（`durable/draft-gate.ts:2-25`，outbox 投递器）+ mailer.ts SMTP 通道（README:259-284）。

**评级 🟢**；P1 做 Gmail 连接器接 outbox 即全链反超。

### 2.7 自动化 —— 🟢 基本对齐

**星轨**：`scheduler/scheduler.ts:38-49,78-155`（cron / interval / once、错过触发、心跳）→ `task-executor.ts:83-179,229-267,291-328`（防重复、same/new-session 显式绑定、withUnattendedSessionModes 临时 full-access 后还原、runtime.prompt）+ `task-storage.ts`。

**pi-kernel**：`durable/task-queue.ts`——JSONL 先落盘、重开续跑、requestId 幂等、schedule / catchup / manual 三触发。

**差距两细节**：① 显式 same/new-session 绑定策略 ② 临时提权与还原。

**评级 🟢**；P1 补齐两细节 + 自动化 ADR。

### 2.8 批量任务 —— 🟡 功能性

**星轨**：`batch-tasks/batch-task-executor.ts:82-185,197-219,441-584` + `queue.ts:5-27` + batch-task-state / batch-task-storage——per-project 并发调度器（runningByProject / pendingByProject / enqueueJob / drainQueue、pLimit 限流）。

**pi-kernel**：panel-next Batch 视图就位，**缺执行器**。

**评级 🟡**；P1 移植调度结构（视图已有，只补执行层）。

### 2.9 持久化 —— 🟢

三方同源官方 durable 底座：defineDoc / defineDocFamily（版本校验 / 迁移 / checkpoint，`durable/src/documents.ts:38-90,147-208`；`index.ts:2-25`）；storage/jsonl + storage/sqlite 双后端。

**pi-kernel 小差距**：未启用 sqlite 后端、未用 defineDoc 迁移链。

**评级 🟢**；P2。

### 2.10 权限 / 沙箱 —— 🟢+🟡

**pi-kernel 领先**：session-roots 读写分级、三层安全模型（README:480-485）、request-broker unattended 抑制、autonomy 分级。

**官方有而 pi-kernel 无**：容器化选项（`docs/containerization.md:9-18,30-70,153-183`——Plain Docker / OpenShell / Gondolin micro-VM）。

**评级 🟢+🟡**；P2：不自研 VM，补 OpenShell / Docker 接入文档。

### 2.11 审批 / 审计 / Agent 治理 —— 🟢 pi-kernel 领先

audit-log 全量 JSONL 回放、draft-gate（outbox 投递器）、Agent Mesh v0.7（README:398-421——一层嵌套刹车、预算父子组合）、CostLedger + agent_pause 熔断、P1–P4 制度（openworker-parity-v1）。**两个对标均无等价物。**

### 2.12 多供应商 AI —— 🟡

**官方** `ai/src/index.ts:4-24` + `env-api-keys.ts:73-144`：六供应商（OpenAI / Azure / Anthropic / Google / Bedrock / OpenRouter）env key 自动发现。

**pi-kernel**：OpenAI 兼容网关路线（一家协议接多家）。

**评级 🟡**；P2。

### 2.13 Telemetry —— 🟡

**官方**：packages/telemetry 有契约 + opt-out。

**pi-kernel**：本地审计、无对外契约——隐私取向反而更优。

**评级 🟡**；P2：最小 opt-in 契约（不引入官方默认上报）。

### 2.14 工程成熟度 —— 🟡

**星轨**：ADR 编号体系（0049 / 0065 / 0105 / 0127 / 0138）+ 全量 zh i18n。
**pi-kernel**：317 项测试基线（openworker-parity L174-176）+ typecheck 门禁最严；但**双栈并存**——老 Cordis 栈 vs durable 新栈，缺弃用路线。

**评级 🟡**；P2：ADR 编号化 + 老栈弃用路线。

---

## 三、14 维总览

| # | 维度 | 对官方 | 对星轨 | 级别 |
|---|------|--------|--------|------|
| 2.1 | 扩展/插件 | 🔴 | 🔴 | 结构性 |
| 2.2 | RPC/SDK | 🔴 | 🔴 | 结构性 |
| 2.3 | 分发 | 🔴 | 🔴 | 结构性 |
| 2.4 | 宿主形态 | 🟡 | 🟡 | 功能性 |
| 2.5 | 知识库加工 | — | 🟡 | 功能性 |
| 2.6 | 邮件 | — | 🟢 | 反超 |
| 2.7 | 自动化 | 🟢 | 🟢 | 对齐 |
| 2.8 | 批量任务 | — | 🟡 | 功能性 |
| 2.9 | 持久化 | 🟢 | 🟢 | 对齐 |
| 2.10 | 权限/沙箱 | 🟢+🟡 | 🟢 | 领先+补文档 |
| 2.11 | 审批/审计/治理 | 🟢 | 🟢 | **领先** |
| 2.12 | 多供应商 AI | 🟡 | — | 功能性 |
| 2.13 | Telemetry | 🟡 | — | 功能性 |
| 2.14 | 工程成熟度 | 🟡 | 🟡 | 功能性 |

---

## 四、收敛路径

### P0（结构性，三项互相解锁）

1. **宿主分层决策**：A 升 coding-agent（星轨路线）/ B 维持分层自研——决定 2.1–2.3 的收敛方式，先定此项
2. **plugin/skills-registry → 包管理器**：协议尽量兼容 pi install
3. **控制协议 + SDK**：补 steer / abort / clear_queue 操控面

### P1（产品化）

4. 面板收敛：panel-next 定于一
5. 批量执行器：移植 per-project 调度结构（runningByProject / pLimit）
6. task-queue：same/new-session 绑定策略 + 临时提权还原 + 自动化 ADR
7. Gmail 连接器接 draft-gate / outbox——邮件全链反超
8. 知识库会话化加工管线（processing-session 模式）

### P2（工程）

9. defineDoc 迁移链 + sqlite 后端
10. telemetry 最小 opt-in 契约
11. ADR 编号化 + 老栈（Cordis）弃用路线
12. 容器化接入文档（OpenShell / Docker）

---

## 五、证据索引

### 星轨 OpenWorker
- `packages/runtime-desktop/package.json:21-30`（组合官方 coding-agent）
- `packages/agent/package.json:2-47`（repo 指向 badlogic/pi-mono）
- `packages/runtime-core/package.json:2-58`（RuntimeHost）
- `packages/runtime-knowledge/package.json:19-25`（无 RAG 证据）
- `packages/capability-runtime/package.json`
- `apps/desktop/src/main/scheduler/{scheduler.ts,task-executor.ts,task-storage.ts}`
- `apps/desktop/src/main/batch-tasks/{batch-task-executor.ts,queue.ts,batch-task-state.ts,batch-task-storage.ts}`
- `apps/desktop/src/main/knowledge/{knowledge-service.ts,processing-session-factory.ts,wiki-ops.ts}`
- `apps/desktop/src/main/conversations/desktop-conversation-service.ts:232-255`
- `apps/desktop/src/renderer/{router.tsx:190-196,route-page-loaders.ts}`
- `apps/{im-gateway,remote-relay,ssh-helper}`
- `theme-ui/src/{knowledge,scheduler,batch-tasks,skills}/*`
- `docs/adr/{0049,0065,0105,0127,0138}*.md`
- `zh/settings.json:1655-1695`（邮件仅文案）

### 官方 pi-mono
- `packages/chord/src/{host.ts,loader.ts,reload.ts,contract.ts,state.ts,link.ts,json.ts}`
- `packages/durable/src/{index.ts:2-25,documents.ts:38-90,147-208}` + package.json（jsonl+sqlite 双后端）
- `packages/ai/src/{index.ts:4-24,env-api-keys.ts:73-144}`
- `packages/coding-agent/src/package-manager-cli.ts:50-89`
- `packages/coding-agent/docs/{rpc.md,rpc-commands.md,extensions.md,containerization.md}`
- `packages/telemetry`

### pi-kernel
- `durable/{app.ts:2-103,projections.ts:2-37,task-queue.ts:2-18,draft-gate.ts:2-25,message-gateway.ts:2-23,datastore.ts:2-14,compaction.ts:9-22}`
- `panel-next/src/pages/`（13 视图：AgentSettings/Agents/Appearance/Automation/Batch/Capabilities/Chat/Design/Email/Knowledge/ModelSettings/MoreOptions/PageShell/Scenes）
- `README.md`（v1.1.0：session-roots / request-broker / progress-list / collab-board；Agent Mesh v0.7:398-421；CostLedger；openai-gateway:423-450；mailer:259-284；knowledge-pack:458；三层安全模型:480-485）
- `docs/openworker-parity-v1-20261020.md`（P1–P4 范围收口；L174-176 317 项测试基线）

---

*报告完。评级体系：🔴 结构性差距 / 🟡 功能性差距 / 🟢 持平或领先。*
