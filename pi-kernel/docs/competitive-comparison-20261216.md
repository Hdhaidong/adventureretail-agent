# 竞品全量对比 · pi-kernel v2.5.2(2026-12-16 实测口径)

> 证据来源:GitHub API 实测(2026-12-16)· 本地源码审计(audit-openworker-pimono-gap,星轨证据已平反归属 Astravia)· ADR 0002 附(OpenWork 42 包/DSH 60 包对照)· pi.dev 官网实测 · v2.2.0-v2.5.2 四版本交付记录。
> 闭源产品(ChatGPT/Claude 桌面/Muse)只做**模式层参照**,无清单可核对处如实标注。
> 对比集(host 决策 2026-12-16):pi · Codex · OpenWorker · Astravia · Muse · Monid + 闭源双雄。OpenWork 已移出(历史依据留 ADR 0002 附)。

---

## 〇、总记分卡

| 对手 | 体量 | 对比维度 | 我方状态 |
|---|---|---|---|
| **pi**(上游) | 126K★ | 12 维对齐矩阵 | 8 🟢 / 2 🟢超越 / 1 🟡(MCP 传输面) / 1 ⚪声明不做(树形) / 依赖 1.4 vs 1.10 实测挂 v2.6 |
| **Codex** | 138.7K★ Rust | 架构/沙箱 | 四层已吸收(会话/上下文/模型客户端/执行策略);**OS 级沙箱为唯一结构差距**(接入点已备,syscall 级长期) |
| **OpenWorker** | 23.7K★ Rust | 桌面/长任务 | 持久化/日志流/crons/多租户四项已对齐(v2.1.0);内部细节无清单可核对(Rust 仓未逐包审) |
| **Astravia** | 68★ pi-mono vendored | 宿主/面板/知识 | 宿主分层相反(它高层我低层);知识加工/邮件/批量三差距已闭;面板规格对齐其 sidebar |
| **Muse** | 闭源 | 长任务五维 | 4/5 对齐或领先(执行/记忆/自唤醒/安全);自进化 v2.0 已补(experience) |
| **Monid** | 6.8K★ | 工具/数据层 | 自研不依赖:MCP 客户端 + own-data 端点 + 工具发现(describe→find) |
| **Claude 桌面** | 闭源 | MCP 语义基准 | tools + resources + prompts 全语义面 ✅;传输 stdio/http(SSE 解析)✅ |
| **ChatGPT 桌面** | 闭源 | 模式层基准 | 引导/安装器/面板三处已对齐(v2.1.0) |

**治理面(审批/审计/成本护栏/读写分级/Agent Mesh 治理/自治三级)——全部对比对象均无等价物。这是本内核的差异化底盘。**

---

## 一、vs 官方 pi(上游,126K★)——12 维逐项

| # | 维度 | 上游现状(pi.dev 2026-12) | pi-kernel v2.5.2 | 状态 |
|---|---|---|---|---|
| 1 | MCP | **内置 MCP + Codemode**(JS 沙箱组合调用) | 自研客户端:tools + resources + prompts(v2.4)+ stdio/http 传输;Codemode 无 | 🟡 语义面齐,传输面齐,Codemode 缺 |
| 2 | 四模式 | interactive / print-JSON / RPC / SDK | REPL ✅ · print/JSON ✅(v2.3 `agent:print`)· RPC ✅(control-rpc)· SDK ✅(spawnControlClient + sdk/) | 🟢 |
| 3 | 树形会话 | /tree 分支导航,分支单文件 | 线性 append-only(**声明不做,ADR 0005**:树破坏审计语义;分叉=new_session+experience+documents) | ⚪ 有意设计 |
| 4 | Packages | pi install npm:/git: | package-manager:npm/git/local 三源真实安装器(v2.2)+装后 name/version 归一 | 🟢 |
| 5 | 扩展热加载 | /reload | hot-reload native:facet 契约+指纹+兼容门+node-loader 临时唯一路径击穿+**resolve(facet) 重绑+rebound 事件**(上游无) | 🟢 |
| 6 | Skills | SKILL.md 按需加载 | skills-registry + `.pi/skills/`(同一规范) | 🟢 |
| 7 | 多供应商+热切换 | 15+ providers,/model Ctrl+L | failover 链按角色声明 + OpenAI 兼容网关;/model 热切换(v2.4,经 durable configure) | 🟢(本版闭环) |
| 8 | Compaction 可定制 | extension 实现主题级摘要 | compaction 超限折叠;定制钩子未见 | 🟡 |
| 9 | Steering/follow-up | Enter 打断转向/Alt+Enter 追问 | steer(打断+入队下轮消费)/follow_up——语义同构 | 🟢 |
| 10 | 权限/路径/沙箱 | extension 示例(permission-gate/protected-paths/sandbox) | **内核级**:coding-tools 路径监狱+审批升级闸+session-roots 读写分级+sandbox-provider(local/docker)+autonomy 三级 | 🟢 超越 |
| 11 | Sub-agents | 无内置,extension 示例 | Agent Mesh v0.7(一层嵌套刹车+预算父子组合+自治单调性)+agent-runtime/react | 🟢 超越 |
| 12 | 无 TODO/无后台 bash/无权限弹窗哲学 | primitives not features | 同向且更严:channels_send 必过闸、bash 必经 sandbox+gate | 🟢 同向 |

**依赖漂移实测**:安装树 1.4.0 vs npm 1.10.0。升 1.10 三处破坏:① schema 系统更换(pi-schema DSL,~30 文件工具面重写——最大项)② chord Context/copyJson 重排 ③ 红利=内置 MCP+compat。已回滚,迁移清单留 v2.6(见 alignment 文档)。

## 二、vs Codex(138.7K★ Rust,Apache-2.0)——架构/沙箱逐项

| 维度 | Codex | pi-kernel | 状态 |
|---|---|---|---|
| 会话引擎 | codex-rs rollout | rollout append-only JSONL(resume 重建)——**按 codex-rs 模式吸收** | 🟢 |
| 上下文管理 | ContextManager | ContextTracker + compact 折叠(保护项/单摘要锚点)——吸收 | 🟢 |
| 会话模型 | Session/Turn | Session/Turn 两层,回合串行——吸收 | 🟢 |
| 模型客户端 | ModelClient(SSE+退避) | SSE 流式+onDelta+429 指数退避(Retry-After)+400 fail fast——吸收 | 🟢 |
| 执行策略 | execpolicy | execpolicy:allow/deny/ask,构造期校验,前缀+参数条件——吸收 | 🟢 |
| **沙箱** | **syscall 层强制:macOS Seatbelt / Linux Landlock** | 语义三层(命令策略→审批升级→路径监狱)**完备**;**syscall 层强制缺**——sandbox-provider(local/docker)接入点已备,Windows 无等价物 | 🟡 唯一结构差距(长期项) |
| 治理面 | 无等价 | draft-gate/audit-log/session-roots/CostLedger/autonomy | 🟢 超越 |
| 形态 | CLI(TUI) | 内核+面板+桌面(不同宿主定位) | — |
| 规模 | 138.7K★/22K forks/31K issues | 73 套件/25+ 模块(不同阶段产品) | — |

专座:`docs/architecture-vs-codex.svg`(内核架构对比图,v2.0.0 口径)。

## 三、vs OpenWorker(23.7K★ Rust,MIT,andrewyng 本号,openworker.com)

| 维度 | OpenWorker | pi-kernel | 状态 |
|---|---|---|---|
| 定位 | Andrew Ng's open-source AI coworker(Rust) | 自研原生电商 agent(PI DUA) | 不同生态的桌面对标 |
| 持久化/日志流/crons/多租户 | 四项能力 | **v2.1.0 已逐项对齐**(durable scheduler/outbox 流/多租户 -Tenant) | 🟢(对齐记分口径) |
| 创建速度 | 2026-07 创建,5 个月 23.7K★/3.4K forks | — | 增速标杆,值得持续观察 |
| 内部架构 | Rust 仓未逐包审(505 open issues) | — | **无清单可核对**,不下断言 |
| 与 OpenWork 关系 | 并存(两仓 2026-12-16 同日活跃) | 对标主体=本号 OpenWorker(host 决策) | — |

## 四、vs Astravia(68★,pi-mono vendored,Apache-2.0)——同上游家族逐项

**血统实证**:`@astravia/agent-core` author=Mario Zechner,repo 指向 badlogic/pi-mono;`runtime-desktop` 依赖官方 coding-agent+runtime-mcp+runtime-storage——**高层宿主路线**(29 包,预算花产品壳)。

| 维度 | Astravia | pi-kernel | 状态 |
|---|---|---|---|
| 宿主分层 | 高层:组合官方 coding-agent(吃现成 RPC/扩展/技能) | 低层:pi-durable 自研,治理面自有 | 相反路线,各有理(平台税 vs 治理投资) |
| 面板 | theme-ui/theme-sdk(sidebar 4+4 规格) | panel-next 对齐其 sidebar+SidebarNavBadge 规格;**新增凭据/文档/产物三页为其所无** | 🟢 规格对齐+超越 |
| 知识库 | runtime-knowledge 仅依赖 yaml(无 RAG/加工管线) | processing-session 会话化加工(v2.3 闭)+knowledge-pack | 🟢 反超 |
| 邮件 | 仓内无 Gmail/SMTP 实现(仅文案) | draft-gate+SMTP 全链+邮件页审批 | 🟢 反超 |
| 批量任务 | batch-task-executor(per-project+pLimit) | batch-executor(v2.3 闭)+面板 Batch 页 | 🟢 对齐 |
| 沙箱 | — | sandbox-provider local/docker(v2.2) | 我方独有 |
| 治理面 | 无等价物 | 审批/审计/成本/ Mesh | 🟢 超越 |
| 分发 | 桌面应用(download 页,SPA 未深核) | NSIS/zip 打包线(v2.1.0)+alpha 未签名 | 它靠前(产品化) |

## 五、vs Muse(Meta,闭源)——长任务五维

| 维度 | Muse | pi-kernel | 状态 |
|---|---|---|---|
| 长任务执行 | 后台持续工作 | task-queue(schedule/cron/manual+重开续跑+失败隔离+崩溃恢复)+batch-executor | 🟢 |
| 记忆 | remembers | session rollout+compaction | 🟢 |
| 自唤醒 | ✅ | collab-board sleep_for | 🟢 |
| 安全(不可逆先问) | ✅ | 审批/草稿/自治三级/成本护栏——**审计口径唯一「领先」标记项** | 🟢 领先 |
| 自进化 | Learning on the Job | experience 自动记录/召回/注入(v2.0 补齐)+evolve 聚合 | 🟢(v1 审计唯一结构性差距已闭) |
| computer-use 全端(手机屏) | ✅ | browser/computer 两扩展(桌面) | 🟡(差距,定位不同) |

## 六、vs Monid(6.8K★)——工具/数据层

| 维度 | Monid | pi-kernel | 状态 |
|---|---|---|---|
| 定位 | agent 工具的 OpenRouter(数百端点一 key) | 自研工具层**不依赖** Monid | 策略差异 |
| 工具发现 | — | mcp_discover(describe→find 语义) | 🟢 对齐其核心交互 |
| 数据端点 | 数百预置 | own-data 端点注入机制(端点自带 envKey 诚实降级) | 🟡 机制有,预置端点数无(业务层按需挂) |

## 七、闭源双雄(模式层参照)

| | ChatGPT 桌面 | Claude 桌面 | pi-kernel |
|---|---|---|---|
| 引导/安装器/面板 | **基准**(v2.1.0 三处对齐:一键安装器+原生面板+首跑向导) | 同类 | 🟢 模式对齐 |
| MCP | 支持 MCP 应用 | **MCP 首发宿主**(Anthropic 提出;预置 Drive/Slack/GitHub/Git/Postgres/Puppeteer) | tools+resources+prompts 同语义;stdio+http 传输 ✅ |
| 功能清单 | **无清单可核对**(闭源) | 同 | 红线:不编造对照 |

## 八、治理面详表(全部对手无等价物——差异化底盘)

| 机制 | pi-kernel 落点 | 语义 |
|---|---|---|
| 审批升级协议 | draft-gate + checkWithEscalation | 首拒+机器可读提示→原样重试→人工确认;**每次新参数重新握手** |
| 审计回放 | audit-log 全量 JSONL | 工具调用+审批决定逐条,可完整回放 |
| 读写分级 | session-roots + 路径监狱 | resolve 后必须落在工作区内 |
| 无人值守抑制 | request-broker | unattended 抑制 |
| 成本护栏 | CostLedger + agent_pause | 每日请求数/token 硬上限,超限熔断 |
| Agent 治理 | Mesh v0.7 | 一层嵌套刹车+预算父子组合+自治单调性+血缘审计 |
| 凭据治理 | credentials(ADR 0003) | env 记账默认不落盘+opt-in vault+脱敏+显式授权白名单 |
| 渠道治理 | channels_send 过闸 + 入站验签 | 外发必过闸;入站验签不过即拒 |

## 九、残余差距全清单(v2.5.2 后)

| # | 差距 | 对照 | 状态/路径 |
|---|---|---|---|
| 1 | syscall 级沙箱强制 | Codex | 长期项(Windows 无等价物);docker 接入点已备 |
| 2 | Codemode(JS 沙箱组合调用) | pi 内置 | 未做;与 tool-gate/execpolicy 结合是差异化机会 |
| 3 | 树形会话 | pi | ⚪ 声明不做(ADR 0005) |
| 4 | MCP 上游内置客户端吸收 | pi 1.10 | schema 迁移绑定(v2.6 清单已落档) |
| 5 | Compaction 定制钩子 | pi | 未做 |
| 6 | 多供应商 env-key 自动发现(6 家) | pi ai 包 | OpenAI 兼容网关替代中 |
| 7 | 真实渠道凭据配置 | OpenWork/OpenWorker | env 口径就绪,等真实凭据(人工) |
| 8 | computer-use 全端(手机屏) | Muse | 定位不同,未排期 |
| 9 | 凭据 OS keychain | DSH | vault 已够用,keychain 列评估 |
| 10 | acp/ptc-runtime/lsp | DSH | 低优先,明确不急 |

## 十、结论

1. **治理面是本内核不可复制的底盘**(8 机制,全对手无等价物)。
2. **对上游 pi**:12 维零红项,2 项超越(治理/Agent 治理),唯一主动放弃=树形会话(ADR 0005);依赖 1.10 迁移是唯一大工程(清单已落档)。
3. **对 Codex**:五层吸收+沙箱接入点;syscall 级为唯一结构差距。
4. **对 Astravia**(同上游家族唯一同行):知识/邮件/批量三差距全闭,治理面+沙箱+凭据/文档/产物为其所无;它领先在产品化分发(桌面应用成熟度)。
5. **渠道全链**(出站三渠道+入站验签编排)为对比集中独有完整度。
6. **诚实边界**:OpenWorker 内部架构、Muse/闭源双雄功能清单——无清单可核对,不做断言。

---

## 十一、桌面版本对比(2026-12-16 releases 实测)

### 发布矩阵

| 产品 | 桌面形态 | 平台产物 | 签名/更新 | i18n |
|---|---|---|---|---|
| **ChatGPT 桌面** | 闭源原生(macOS/Windows) | 官方分发 | 官方签名+自动更新 | 多语言 |
| **Claude 桌面** | 闭源(Electron 系) | 官方分发 | 官方签名+自动更新 | 多语言;**MCP 首发宿主**(Customize→Skills 上传流) |
| **Codex** | **CLI(Terminal,无 GUI 桌面;IDE 扩展未核)** | npm/dist | npm 通道 | en |
| **OpenWorker** | 桌面 app(**Rust 系,65-83MB,Tauri 级**)+ CLI 单文件 | mac(dmg,arm/x64)· Win(setup.exe+msi)· Linux(tar.gz+install.sh) | **.sig 签名** + **latest.json 自动更新**(该文件 56.5 万次下载!) | **英文+简体中文** |
| **Astravia** | Electron 桌面(430-480MB) | **五平台全套**:mac zip/dmg ×2 架构· Win exe/msi/zip· Linux AppImage/rpm | blockmap 自动更新脚手架 + **github-actions 全自动发版**(bot 发布) | 中文为主+英 |
| **Muse** | 闭源全端(手机+电脑) | — | — | — |
| **我们** | ① Web 面板(8902,16 视图,PWA)② `AdventureRetailAgent.cmd` 一键启动器 ③ Electron 壳 v0.7.3(NSIS 配置)+ PI DUA 桌面启动器(WinForms 原生面板) | **仅 Windows**(Web 面板全平台) | **未签名 + 无自动更新**(已知未解缺口) | 中文硬编码 |

### OpenWorker 0.3.0 的三个对标信号(实测 release notes)

1. **安全即卖点**:集成 **NVIDIA OpenShell**(Open Agent Safety Platform)——每 agent 独立 Linux 容器,**Landlock+seccomp 逐进程强制**;无 Docker 时用 OS 原语兜底(Mac/Win 改进中)。Settings▸Sandbox 引导式开箱。——我们的 `containerization.md` 早就文档化了 OpenShell 选项与 Gondolin/Docker 三模式,**他们把它 ship 了**;我们的 sandbox-provider(docker 接入点)接 OpenShell 同款即对齐。
2. **Machines 远程常驻**:任务跑在远程机器,合盖继续;`openworker join/up/machine` CLI + 桌面远程控制。——我们 durable-host 的常驻调度是同方向地基,远程 Machines 未做。
3. **Skills 生态外挂**:把「app-building skill」打包发到 **Claude 的 Skills 上传流**(借 Claude Desktop 分发)——跨宿主技能分发的巧劲;我们的技能包可同法进 Claude/Magpie 生态。

### Astravia 的桌面精品信号

- 发布节奏 6 天一版(github-actions 自动),重开大稿 48s→0.3s 的性能工程
- 会话 UX:消息排队+撤回+**任意轮分叉**、服务商密钥容错(单错不拖全家)、粘贴巨量不卡
- 我们对应:分叉已声明不做(ADR 0005);**消息排队/撤回可做**(会话 UX 小项);密钥容错=各家必修

### 桌面差距清单(按精品优先级)

| # | 差距 | 对标 | 路径 |
|---|---|---|---|
| 1 | **签名 + auto-update** | OpenWorker .sig+latest.json / Astravia blockmap | electron-builder 签名钩子(AR_SIGN_CERT 已预留)+latest.json 通道——基础信任,最高优先 |
| 2 | **OpenShell/容器沙箱默认开** | OpenWorker 0.3.0 主打 | sandbox-provider 接 OpenShell(文档已有),Settings▸Sandbox 同款引导页 |
| 3 | GUI i18n(en/zh) | OpenWorker/Astravia | 文案层抽出——工程小,精品感大 |
| 4 | 多平台打包(mac/linux) | 全对手 | electron-builder 矩阵扩(mac dmg/linux AppImage) |
| 5 | 消息排队/撤回 | Astravia | 会话 UX 增量(不碰 ADR 0005 的树形决策) |
| 6 | 远程 Machines | OpenWorker | durable-host 常驻调度已同向;远程 join 协议未做 |
| 7 | 语音输入 | ChatGPT 桌面 | 模式层,未排期 |

---

## 十二、OpenWorker 源码级详比(2026-12-16 GitHub API 实测;MIT 全开源,可逐文件对比)

### 架构形态

| | OpenWorker | pi-kernel |
|---|---|---|
| 语言栈 | **Python 引擎(coworker/)+ Rust 桌面壳(surfaces/)+ STT 语音(sst/)** | TypeScript 全栈(pi-durable 底座 + native 模块) |
| 引擎组织 | **单文件巨石**:engine.py 226KB(约 5-6K 行)+ agent.py 52KB | 模块化:25+ durable native 模块,单一职责 |
| 桌面 | surfaces/(Tauri 级 65-83MB 产物) | panel-next(Web)+ Electron 壳 + cmd 启动器 |
| 打包 | pyproject(Python)+ packaging/(单二进制) | npm/jiti + NSIS 配置 |

### coworker/ 引擎模块清单(实测 60+ 项)——对照我方落点

| OpenWorker 模块 | 语义(由名+release notes 实证) | pi-kernel 对应 | 状态 |
|---|---|---|---|
| engine.py(226KB) | agent 循环巨石 | durable 会话=agent loop + agent-runtime/react(模块化) | 🟡 语义同构,组织相反 |
| agent.py + agents/ | agent 定义与多 agent | AgentDefinition + agent-runtime/host + Mesh 治理 | 🟢 治理面我方独有 |
| **compaction.py(36KB)** | 上下文压缩 | compaction.ts(857 行,SpanSummarizer 注入+机械提取)——**同域同深度** | 🟢 平 |
| **decision_reviewer.py(69KB)+review_facts.py(50KB)+reviewer.py(28KB)** | **决策审查/事实复核系统** | 无等价物 | 🔴 我方缺——决策质量治理,值得吸收(与 approval 互补:审批管权限,reviewer 管质量) |
| readonly.py(69KB) | 只读模式(全 agent 只读姿态) | autonomy=observe + L1 只读引擎 + session-roots | 🟢 对齐(DUA L1 即只读形态) |
| audit.py + provenance.py | 审计+溯源 | audit-log + provenance 无 | 🟢 审计对齐;provenance 缺(血缘已在 Mesh 血缘审计部分覆盖) |
| risk.py + workspace_safety.py(20KB)+workspace_trust.py | 风险评级+工作区安全/信任 | session-roots+路径监狱+approval | 🟢 对齐(worktree 隔离它有) |
| secrets.py | secrets 管理 | credentials-native(v2.2) | 🟢 对齐(env 记账 vs 其方案,细节未读) |
| statelock.py | 状态锁(并发保护) | request-broker + task 防重叠 | 🟢 对齐 |
| selfwake.py + subscriptions.py + subscription_sync.py | 自唤醒+订阅 | collab-board selfwake + webhook 订阅 | 🟢 对齐 |
| inbox.py+inbox_routing.py+unrouted.py | 收件箱+路由+死信 | message-gateway inbox + channel-inbound 编排(unrouted=我方「未知渠道抛错」的隔离变体) | 🟢 对齐 |
| mentions.py | @提及解析 | 无(@ 语义未做) | 🟡 小项 |
| cloud.py(36KB) | 云同步/订阅 | 无(本地优先) | 🟡 定位差异 |
| memory/ | 长期记忆 | experience(自进化)+documents | 🟡 形态不同(其 memory/ 专库) |
| mcp/ + providers/ | MCP+多供应商 | mcp-native + provider-discovery + OpenAI 兼容网关 | 🟢 对齐 |
| skills/ + teams/ + tools/ | 技能/团队/工具 | skills-registry + Mesh teams 无 + 工具面 | 🟡 teams=agent-team(其 Team View 有 UI) |
| tui/ + server/ + headless/ + web/ | 多表面 | cli/REPL + control + print + 面板 | 🟢 对齐 |
| worktrees.py + git_settings.py | git worktree 隔离 | 无(git 集成未做) | 🟡 值得记 |
| automation/ + connectors/ + remote/ + sandbox/ + stt/ | 自动化/连接器/远程/沙箱/语音 | task-queue+scan / channels / —(远程未做)/ sandbox-provider / 语音未做 | 🟡 各有缺口 |
| workerbots/ + surfaces/ + harness/ + packaging/ | workerbot 定义+桌面壳+打包 | —(业务仓+面板+NSIS) | — |

### 结论(OpenWorker 详比)

1. **它是「巨石 Python 引擎 + 精品桌面壳」**;我们是「模块化 TS 内核 + Web 面板」——工程路线相反,产品能力高度同构(压缩/审计/收件箱/自唤醒/订阅/skills/teams 全对上)。
2. **唯一让我方眼前一亮的独有面:决策审查系统**(decision_reviewer+review_facts+reviewer 共 147KB——对 agent 决策做事实复核与质量审查)。这是治理的另一半(审批管权限,它管质量),**值得吸收为 v2.7 候选**(decision-review 模块)。
3. **它没有而我们有的**:凭据脱敏白名单治理、documents/artifacts 产物面、供应商发现面板、MCP resources/prompts 客户端面、docker 沙箱供应商、面板任务管理闭环。
4. 规模感:coworker 引擎单仓 60+ 模块、engine.py 226KB——成熟度高;我们 25+ 模块各自单一职责,可维护性路线不同。

---

## 十三、OpenWorker 源码整体收编(全部吸收,host 决策 2026-12-16)

**决策**:「直接把源码全部吸收,反正是 PI 路线」——MIT 收编,对齐 Astravia vendor pi-mono 的先例。

**网络实测**:git→github 双协议被重置(本环境),npm 无此包——源码体积传输暂不可达。**已备自动收编脚本** `scripts/absorb-openworker.ps1`(host 网络窗口期一键:克隆→去 .git→vendor→生成吸收地图),幂等可重跑。

**已到手的收编地图**(GitHub API 目录实测,coworker/ 引擎 60+ 模块):

| 相位 | 内容 | 状态 |
|---|---|---|
| P1 vendor | 整仓收编(openworker/,去 .git,保留 LICENSE)+ 吸收地图生成 | 脚本就绪,待网络窗口 |
| P2 Python 环境 | pip install -e(pyproject:starlette/httpx/boto3)→ boot coworker server | 待 P1 |
| P3 双引擎接线 | 面板代理 /ow → coworker server;渠道/任务事件 → 我方 decision-review 捕获 | 待 P2 |
| P4 治理合流 | coworker 审计/风险/决策事件 → 我方 audit-log/decision-review 统一账本 | 待 P3 |

**吸收优先序**(按 §十二 源码详比):决策审查系统(decision_reviewer/review_facts/reviewer 147KB)→ unrouted 隔离模式 → mentions 解析 → Teams/Team View → Machines 远程 → STT 语音 → cloud.py(本地优先定位,缓)。

**已知对照速记**(coworker/ 实测目录):engine.py 226KB 巨石循环 · compaction 36KB(同域)· decision_reviewer 69KB+review_facts 50KB+reviewer 28KB(决策审查)· readonly 69KB · audit+provenance · risk+workspace_safety/trust · secrets · statelock · selfwake+subscriptions · inbox+routing+unrouted · mentions · memory/ · mcp/ · providers/ · skills/ · teams/ · tools/ · tui/server/headless/web 多表面 · worktrees+git_settings · automation/connectors/remote/sandbox · workerbots/ + surfaces/(桌面) + harness/ + packaging/ + stt/(语音) + .claude/(Claude Code 配置)。
