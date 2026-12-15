# 业务 Agent 底座（Business Agent Base）

**版本**：base 2.0.0（2026-12-15）　**性质**：无业务 · 可复用的 Agent 底座（单一项目）
**定位**：其他业务 agent / 品牌 flavor 的起点 —— **整个项目就是一个底座**；业务能力只通过技能包（`skills/` → `.pi/skills/`，桌面 `resources/skills`）注入。

## 组成（根目录，三个子项目 + 内核包）

| 组件 | 路径 | 版本 / 来源 | 说明 |
|---|---|---|---|
| PI DUA 内核包 | `kernel/` | `ar-kernel-1.3.zip` 展开（26 entries，sha256 `c7a9843b…`） | 纯内核：AGENTS.md / README / 启动器 / durable-host / kernel-server / kernel-panel / electron 壳；**不含业务 UI、不含技能包** |
| pi-kernel（TS 内核） | `pi-kernel/` | pi-kernel @ `7203e1c`（v2.1.0 线） | Cordis 式插件内核：cli / durable / kernel / plugins / panel-next（v1.1 星轨式面板源码 + dist）/ scripts / test；`npm install` 后 `npm run cli` 启动，控制台 :8901 |
| 桌面客户端（Electron 壳） | `adventure-desktop/` | adventure-desktop v0.7.3 源码 | 三区 IA（频道/任务/管理）+ 内嵌内核控制台（iframe = panel-next）；依赖 sibling `../pi-kernel`；`npm install && npm run dist` 出 NSIS 安装器 |
| 业务层（本项目自身） | `skills/` `routes/` `docs/` `research/` `desktop/` | AR 事实源 v2.4.0 | **仅供 Adventure Retail**；派生其他业务 agent 时替换为业务自己的技能包 |
| 本指南 | `base/README.md` | — | 派生步骤与红线 |

## 派生新业务 agent（推荐流程：整个项目 fork / 复制）

1. 复制本项目为新的业务 agent 仓（例如 `<brand>-agent`）；删除/替换 `skills/`、`research/`、`docs/` 里的 AR 业务内容，保留 `kernel/`、`pi-kernel/`、`adventure-desktop/`、`base/`、`routes/pi/`。
2. **品牌化**：
   - `kernel/AGENTS.md`：产品名与人设（保持「无业务」机制描述不变）
   - `pi-kernel/panel-next/src/AppShell.tsx`：`AR` / `Adventure Retail` / `Console` 字标（或改 `theme.ts` classNames + CSS）
   - `adventure-desktop/package.json`：`name` / `productName` / `appId`；`electron-builder.yml`：`appId` / `productName` / `artifactName`
3. **业务能力**：把技能包放进 `skills/`（每个目录含 `SKILL.md` + frontmatter）；`kernel/install-ar-agent.ps1` 挂载到 `.pi/skills/`；桌面打包时 `adventure-desktop/build-skills.ps1` 生成 `resources/skills/`（技能与底座解耦）。
4. **面板**：`pi-kernel/panel-next` 走真实路由（`/automation`、`/knowledge`、`/abilities`、`/batch-tasks`、`/settings/*`、`/workspace/<plugin>/<view>`、`/new-session/*`）；新增业务视图用 `WORKSPACE_NAV` 扩展（按序追加主区）；**不要加 CRM / 业务后台视图**。
5. **构建**：
   - 内核控制台：`cd pi-kernel && npm install && npm run cli`
   - 面板：`cd pi-kernel/panel-next && npm install && npm run build`
   - 桌面：`cd adventure-desktop && npm install && npm run dist`（Windows 本机若 NSIS 写 D 盘受限：输出/临时目录放 C 盘）
6. **发布**：`VERSION` 统一版本源；tag + GitHub Release（内部试用版 pre-release）；内核包 / facts 包附 `.sha256`；仓库保持 private，试用版不签名（不要证书）。
7. **红线**：数据纪律（来源 + 核验日期 + UNVERIFIED 显式）；半自动（账号/后台/投放人工执行，不持凭据）；L2 写边界仅工作区物料文件；不把内核/脚本能力写成面板功能。

## 版本

- base 2.0.0（2026-12-15）：单一项目 = kernel 1.3（PI DUA）+ pi-kernel（panel-next v1.1）+ adventure-desktop v0.7.3 源码
