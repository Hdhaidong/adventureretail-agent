# 竞品对标 · 纯 agent 内核赛道全扫描（AR Kernel v2.1.0）

**日期**：2026-12-13（2026-12-15 现状更新）　**对标范围**：agent 运行时/框架（纯内核，不带业务）
**前置**：内核 v2.1.0（2026-12-13 发布）包含双引擎 + durable 持久层 + 桌面三入口 + Swarm + cron + 多租户 + Electron + 签名流程

---

## 一、竞品清单

| 竞品 | 公司 | 定位 | GitHub Stars | 语言 |
|---|---|---|---|---|
| AR Kernel v2.1.0 | 嘉兴砥石 | PI DUA 双引擎 + durable + 桌面 | 私仓 | TS/PS |
| LangChain/LangGraph | LangChain | agent 编排框架 | 90k+ | Python |
| AutoGen | Microsoft | 多智能体对话框架 | 30k+ | Python |
| CrewAI | CrewAI | 角色制多智能体 | 20k+ | Python |
| OpenAI Agents SDK | OpenAI | OpenAI 生态 agent 框架 | 新 | Python |
| pi（上游底座） | earendil-works | 极简 agent harness | 新 | TypeScript |
| DeepSeek Harness | deepseek-ai | 全平台 agent | — | TS/CSS |
| OpenWorkers | 开源 | serverless JS worker 运行时 | 241 | Rust |

## 二、能力矩阵（12 维）

| 能力 | AR | LangGraph | AutoGen | CrewAI | OAI SDK | pi | DSH |
|---|---|---|---|---|---|---|---|
| 技能/工具规范 | Agent Skills | Tools | Tools | Tools | Tools | Agent Skills | Agent Skills |
| **双引擎读/写分离** | ✅ 独有 | ❌ | ❌ | ❌ | ❌ | ❌ | ⚠️ 沙箱策略 |
| **持久层（SQLite）** | ✅ pi-durable | ⚠️ 需自接 | ⚠️ 内存 | ❌ | ❌ | ⚠️ 文件 | ⚠️ 文件 |
| **崩溃恢复** | ✅ 检查点续跑 | ❌ | ❌ | ❌ | ❌ | ❌ | ⚠️ 会话 |
| **任务图** | ✅ 实测 | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ |
| **定时任务** | ⚠️ durable+Win（脚本层，UI 未暴露） | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| **桌面 GUI** | ✅ 三入口 | ❌ | ⚠️ Studio | ⚠️ Web | ❌ | ⚠️ TUI | ✅ |
| **模型自由度** | ✅ 任意 | ✅ 任意 | ✅ 任意 | ✅ 任意 | ⚠️ OAI 优先 | ✅ 任意 | ⚠️ DeepSeek |
| **多租户** | ✅ v1 | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **一键安装** | ✅ NSIS 安装器 | ⚠️ pip | ⚠️ pip | ⚠️ pip | ⚠️ pip | ✅ .sh | ⚠️ AppImage |
| **权限/沙箱** | ⚠️ 白名单 | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ 原生 |
| **许可证** | Proprietary | MIT | MIT | MIT | MIT | MIT | MIT |

> 注（2026-12-15 核实）：AR 的定时任务 / 多 agent 编排为**内核 / 脚本层**能力（`durable-host/scheduler.mjs`、`register-cron.ps1`、`swarm.ps1`、`multi-agent.mjs`）；AR 桌面包（adventure-retail/desktop，PI DUA）的 UI 未暴露任务 / 自动化操作入口（`kernel-panel.html` 的「自动化」只是静态说明卡）。adventure-desktop Electron 客户端有「任务」页，自动化在「管理 → 内核控制台」panel-next 里。

## 三、AR 独有能力（赛道无人做）

| 独有 | 说明 |
|---|---|
| 双引擎读/写分离 | L1 物理禁写 + L2 物理禁 bash——业务安全硬编码在启动器层 |
| durable 持久层 | 崩溃恢复 + 任务图 + 自续 cron——竞品要么无持久化要么依赖云 |
| 桌面三入口 | TUI 菜单 + WinForms 面板 + GUI 聊天壳——竞品最多一个 TUI |
| 多租户 v1 | -Tenant 会话隔离——agent 框架赛道几乎无人做 |
| Agent Skills 双路线兼容 | 同一套 SKILL.md 在 DSH 和 PI 上都能加载（实测） |

## 四、差距

| 差距 | 谁有 | 补齐 |
|---|---|---|
| 生态/社区 | LangChain 90k stars | 时间——非代码问题 |
| Python 生态 | LangChain/AutoGen/CrewAI | PI 是 TS——不同赛道 |
| 文档/教程 | LangChain 最全 | 随版本迭代 |
| 原生沙箱 | DSH | 容器化可补（中） |

## 五、定位结论

**AR 内核填的空位：「桌面可部署 + 模型无关 + durable 持久层 + 双引擎安全 + 多租户」的轻量 agent 内核。**

- LangChain/AutoGen/CrewAI = Python 库（无桌面、无持久层内置、无多租户）
- DSH = 全平台但绑 DeepSeek 通道
- OpenAI SDK = 绑 OpenAI
- pi 上游 = 极简（无双引擎/durable/桌面）
- OpenWorkers = serverless 基建（非桌面 agent）

双路线对冲：**DSH 给要治理的客户，PI 给要自由度/私有化/多模型的客户。同一套 12 个 skill 两边都能跑。**

## 六、纪律声明

- LangChain/AutoGen/CrewAI 的能力判断基于公开文档与 GitHub 仓库信息（2026-12-13 查证），未逐一安装实测。
- Stars 数为约数（当日检索）。
- OpenAI Agents SDK 较新，能力以官方文档为主。
- 2026-12-15 更新时本机 web_search/web_fetch 不可用，竞品能力未在线复核；仅更新 AR 自身发布现状。

## 七、2026-12-15 现状校正（AR 发布状态）

- **pi-kernel v2.1.0 Release**（2026-12-13）：标题「Adventure Retail agent 桌面版 + 原生面板 + durable scheduler」；资产 `ar-kernel-1.0/1.1/1.2.zip` + `.sha256`，`ar-kernel-1.2.zip` SHA256 校验通过（a4f2ee8c…）。
- **adventure-desktop**：main = v0.6.0（tag `1bbc29b5`）；GitHub Release 最新 v0.5.0 = `adventure-retail-Setup-0.5.0.exe`（169.5MB）+ blockmap + latest.yml → **安装器已补齐**（NSIS）。
- **签名**：未签（`electron-builder.yml` 的 `signAndEditExecutable:false`），签名钩子流程就绪。
- **自动更新**：未接线（无 electron-updater 依赖、无 autoUpdater 代码；latest.yml 只是 electron-builder 元数据）。
- **任务 / 自动化 UI**：AR 桌面包 UI 未暴露（见第二节注）；内核/脚本层能力存在，不可写作桌面面板功能。
- **面板 v1 / v1.1**（12-15）：desktop v0.7.2/v0.7.3 随包（内部试用版）——星轨式侧栏 4+4+工作区视图、拖拽/折叠/会话区/底栏、真实路由 + SPA 回退、token 引导、主题最小契约（`data-theme-surface` ×7 + `ShellClassNames`）；legacy `panel/**` 自 v0.7.1 起剔除。
- **无业务口径**：内核底座无业务视图/无 CRM 入口；桌面发行包内置 14 个技能知识包（`resources/skills`），pi-kernel 源码仍保留 CRM 投影等业务插件支撑代码（默认不暴露）；纯内核包为 `ar-kernel-1.3.zip`。矩阵其余维度（生态/文档/沙箱）无新变化。
