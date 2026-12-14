# Adventure Retail agent · Kernel（PI DUA）v2.1.0

**不带业务的 agent 内核**。运行时：`earendil-works/pi`（MIT，PI 1.3.0 实测）。
业务能力 = 另行挂载的技能包（放入 `.pi/skills/` 或 `~/.agents/skills/` 后 `/reload`）。

## 安装（双击 `install-ar-agent.ps1`，或右键「使用 PowerShell 运行」）

自动检查：Node ≥22.19 → PI CLI → 内核文件完整 → 桌面快捷方式（真实桌面）→ 模型通道引导。
`-Repair` 开关：重新挂载 `.pi/skills/` 下所有技能包。

## 使用（双击 `AdventureRetailAgent.cmd`）

| 菜单 | 引擎 | 工具边界 |
|---|---|---|
| [1] L1 标准引擎（只读） | `-t read`，thinking low | 禁写禁 bash |
| [2] L2 高性能引擎（落盘） | `-t read,edit,write`，thinking high | 禁 bash |
| [3] 冒烟自检 | L1 | — |
| [5] 原生面板 | WinForms 窗口：5s 实时状态 + 会话日志尾流 | — |

模型通道（二选一，`/login` 或 magpie 代理 3425）——**内核不带模型**。

## Web 面板（`node desktop\panel-server.mjs` → http://localhost:8900）

| 路由 | 内容 |
|---|---|
| `/` | 统一桌面 UI（多标签：Dashboard / Platforms / Dual Engine / Execute / Notifications，10s 实时刷新） |
| `/panel` | 经典面板 UI |
| `/supplier` | 供应商视角页 |
| `/classic` | 单页旧版面板 |
| `/api/status` | JSON：kernel / pi / model / skills / mounted / git |
| `/api/run` | POST `{engine, task}` → PI CLI（L1 只读 / L2 落盘，60s 超时） |

辅助入口：`multi-tab-server.js` :8902 · `dashboard-server.js` :8903 · `chat-server.js` :8904（同款 UI 的轻量单用途变体， Electron 壳 `electron\main.js` 加载同一套 UI 并走 IPC）。
模型通道未配置时 UI 明示「⚠ Model: not configured」，执行返回错误信息——不静默失败。
版本唯一源：仓库根 `VERSION` 文件（`/api/status.kernel` 与各 UI 徽标都读它）。

## 技术路线

| 层 | 选型 |
|---|---|
| 运行时底座 | earendil-works/pi（MIT，TypeScript），PI 1.3.0 实测 |
| 技能机制 | Agent Skills 规范（SKILL.md + frontmatter），`.pi/skills/` 递归发现 |
| 双引擎 | L1 / L2（同一套机制两形态，DUAL ENGINE）|
| 持久层升级向 | pi-durable@1.10.0（SQLite / 崩溃恢复 / 任务图）— Experimental |
| 权限边界 | PI 无内置权限系统 → 引擎白名单 + AGENTS.md 写边界；企业交付容器化 |

## 红线

1. 禁 bash（双引擎）；后台/账号类操作永远人工执行
2. 数据纪律：来源 + 核验日期 + UNVERIFIED 显式
3. L2 写边界：仅工作区物料文件

## 版本

- kernel: **v2.1.0**（发布版；内核 zip 线 v1.0 → v1.1（补 Electron 源）→ **v1.2（本次：桌面服务器 ×4 + 统一多标签 UI 活状态收口）**）
- 基于 upstream: earendil-works/pi 1.3.0（MIT）
- 持久层（可选）: pi-durable 1.10.0
