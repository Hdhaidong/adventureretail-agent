# 业务 Agent 底座（Business Agent Base）

**版本**：base 1.0.0（2026-12-15）　**性质**：无业务 · 可复用的 Agent 底座
**定位**：其他业务 agent / 品牌 flavor 的起点 —— 复制本目录即可派生新的业务 agent，业务能力只通过技能包（`.pi/skills/` 或桌面 `resources/skills/`）注入。

## 组成

| 组件 | 路径 | 版本 / 来源 | 说明 |
|---|---|---|---|
| PI DUA 内核包 | `kernel/` | `ar-kernel-1.3.zip`（26 entries，sha256 `c7a9843b…`） | 纯内核：AGENTS.md / README / 启动器 / durable-host / kernel-server / kernel-panel / electron 壳；**不含业务 UI、不含技能包** |
| 面板（星轨式） | `panel-next/` | panel-next v1.1（pi-kernel @ `7203e1c`） | React 控制台 UI：4 常驻 + 4 更多 + 工作区扩展视图、拖拽/折叠/会话区/底栏、真实路由 + SPA 回退、主题最小契约；`src/` 源码 + `dist/` 构建产物 |
| 桌面壳 | `desktop-shell/` | adventure-desktop v0.7.3 源码（Electron） | 三区 IA（频道/任务/管理）+ 内嵌内核控制台；依赖 pi-kernel 作为 sibling（`../pi-kernel`）；技能包经 `resources/skills` 打包 |
| 文档 | 本文件 + 根 README | — | 派生步骤与红线 |

## 派生新业务 agent（推荐流程）

1. 复制 `base/` 到新仓根（或新建仓后复制 `kernel/`、`panel-next/`、`desktop-shell/`）。
2. **品牌化**：改 `kernel/AGENTS.md` 的产品名与人设（保持「无业务」机制描述不变）；改 `panel-next` 的品牌标记（`AppShell.tsx` 里的 `AR` / `Adventure Retail` / `Console`，或通过 `ShellClassNames` + CSS）；改 `desktop-shell/package.json` 的 name / productName / appId 与 `electron-builder.yml` 的 `appId` / `productName` / `artifactName`。
3. **业务能力**：把技能包放进 `skills/`（每个目录含 `SKILL.md` + frontmatter），执行 `kernel/install-ar-agent.ps1` 挂载到 `.pi/skills/`；桌面打包时 `build-skills.ps1` 生成 `resources/skills/` 并由 electron-builder 打进安装器（技能包与底座解耦）。
4. **面板**：`panel-next` 走真实路由（`/automation`、`/knowledge`、`/abilities`、`/batch-tasks`、`/settings/*`、`/workspace/<plugin>/<view>`、`/new-session/*`）；新增业务视图用 `WORKSPACE_NAV` 扩展（按序追加主区），**不要**加 CRM / 业务后台视图。
5. **桌面构建**：`cd desktop-shell && npm install && npm run dist`（需要 sibling `../pi-kernel`；Windows 本机若 NSIS 写 D 盘受限，输出目录 / 临时目录放 C 盘）；产物 `adventure-retail-Setup-<version>.exe` + `.blockmap` + `latest.yml`。
6. **发布**：`VERSION` 统一版本源；tag + GitHub Release（内部试用版 pre-release）；内核包 / facts 包附 `.sha256`；仓库保持 private，试用版不签名（不要证书）。
7. **红线**：数据纪律（来源 + 核验日期 + UNVERIFIED 显式）；半自动（账号/后台/投放人工执行，不持凭据）；L2 写边界仅工作区物料文件；不把内核/脚本能力写成面板功能。

## 版本

- base 1.0.0（2026-12-15）：kernel 1.3 + panel-next v1.1 + desktop-shell v0.7.3
