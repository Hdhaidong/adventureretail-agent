# 业务 Agent 底座（Adventureretail Agent Base）

**版本**：base 3.0.0（2026-12-15）　**性质**：无业务 · 原生自研 · 可复用
**定位**：标准仓只包含无业务的原生自研 agent（Adventureretail Agent）；其他业务 agent / 品牌 flavor **整个项目复制**本仓，注入自己的技能包即可。

## 组成（根目录）

| 组件 | 路径 | 版本 / 来源 | 说明 |
|---|---|---|---|
| PI DUA 内核包 | `kernel/` | `ar-kernel-1.3` 展开（26 entries，sha256 `c7a9843b…`） | 纯内核：AGENTS / README / 启动器 / durable-host / kernel-server / kernel-panel / electron 壳；**不含业务 UI、不含技能包** |
| pi-kernel（TS 内核） | `pi-kernel/` | v2.1.0 线（`7203e1c`） | Cordis 式插件内核：cli / durable / kernel / plugins / `panel-next` v1.1（星轨式面板源码 + dist）/ scripts / test |
| 桌面客户端（Electron 壳） | `adventure-desktop/` | v0.7.3 | 三区 IA（频道/任务/管理）+ 内嵌内核控制台；依赖同级 `../pi-kernel`；`npm install && npm run dist` 出 NSIS 安装器 |
| 本指南 | `base/README.md` | — | 派生步骤与红线 |

## 派生新业务 agent（推荐流程：整个项目复制）

1. 复制整个仓库为新业务 agent 仓（例如 `<brand>-agent`）。
2. **品牌化**：
   - `AGENTS.md` / `kernel/AGENTS.md`：改产品名与人设（保持机制描述不变）
   - `pi-kernel/panel-next/src/AppShell.tsx`：品牌字标（`AR` / `Adventureretail` / `Agent`）
   - `adventure-desktop/package.json`：`name` / `productName` / `appId`；`electron-builder.yml`：`appId` / `productName` / `artifactName`
3. **业务能力**：把技能包放进 `skills/`（每个目录含 `SKILL.md` + frontmatter）；`kernel/install-ar-agent.ps1` 挂载到 `.pi/skills/`；桌面打包时 `adventure-desktop/build-skills.ps1` 生成 `resources/skills/`（技能与底座解耦）。
4. **面板**：`pi-kernel/panel-next` 走真实路由（`/automation`、`/knowledge`、`/abilities`、`/batch-tasks`、`/settings/*`、`/workspace/<plugin>/<view>`、`/new-session/*`）；新增业务视图用 `WORKSPACE_NAV` 扩展（按序追加主区）；**不要加 CRM / 业务后台视图**。
5. **构建**：内核控制台 `cd pi-kernel && npm install && npm run cli`；面板 `cd pi-kernel/panel-next && npm install && npm run build`；桌面 `cd adventure-desktop && npm install && npm run dist`（本机 NSIS 写 D 盘受限时：输出/临时目录放 C 盘）。
6. **发布**：`VERSION` 统一版本源；tag + GitHub Release（内部试用版 pre-release）；附 `.sha256`；仓库保持 private，试用版不签名（不要证书）。
7. **红线**：无业务（不带 CRM / 业务视图）；数据纪律（来源 + 核验日期 + UNVERIFIED 显式）；半自动（账号/后台/投放人工执行，不持凭据）；L2 写边界仅工作区物料文件；不把内核/脚本能力写成面板功能。

## 版本

- base 3.0.0（2026-12-15）：单一项目 = kernel 1.3（PI DUA）+ pi-kernel（panel-next v1.1）+ adventure-desktop v0.7.3
- 业务示例（Adventure Retail）：私仓 `Hdhaidong/adventureretail-skills`
