# 面板布局 · 对齐星轨（Astravia）

**日期**：2026-12-15（v2：补入星轨真实规格）
**范围**：Adventure Retail agent 桌面面板（PI DUA / pi-kernel `panel-next`）
**对齐对象**：星轨（Astravia，`maomaochong-ai/open-astravia`）桌面端「侧边栏主题化基座」+ ADR-0049 能力合一
**事实源**（2026-12-15 实读）：
- 星轨源码（`D:\Hdhaidong-dev\insightmarketplac\astravia` @ `f01c59b`）：
  - `packages/theme-sdk/src/sidebar/types.ts`（SidebarModel / SidebarNavItem / SidebarLabelKey）
  - `packages/theme-sdk/src/app-shell/types.ts`（PageHeader / WindowControls）
  - `packages/desktop-app/src/renderer/domains/project/components/sidebar/useSidebarModel.ts`（PRIMARY_NAV_ITEMS / MORE_NAV_ITEMS / 宽度 / 更多 / 指示条）
  - `docs/theme/sidebar-foundation.md`（结构分区 / region / component override / surface slots / 三层结构）
- 对照实现：`D:\Hdhaidong-dev\pi-kernel\panel-next\src\navigation.ts` / `AppShell.tsx` / `App.tsx` / `index.css`

## 一、星轨侧栏真实规格（目标）

### 1. 结构（默认侧栏，5 段）

| 分区 | 组成 |
|---|---|
| SidebarPanel | 外壳、拖动调宽（resize）、`sidebar.panel` 装饰位 |
| SidebarTopBar | 品牌区、更新按钮、Claw（IM）状态、折叠按钮 |
| SidebarNavigation | 导航区 + 滑动选中指示器（navIndicatorBounds）+ 导航按钮 |
| SidebarProjectsSection | 过滤器（all / normal / batch）、新建项目、项目列表（项目组 / 项目行 / 会话行） |
| SidebarBottomBar | 设置菜单入口 + 消息中心入口 |

### 2. 常驻导航 4 项（PRIMARY_NAV_ITEMS）

| 顺序 | 类型 | 目标 | labelKey | 备注 |
|---|---|---|---|---|
| 1 | `new-session` | 新建会话（按当前 cwd 解析落点） | `sidebar.nav.newSession` | — |
| 2 | `route` | `/automation` | `sidebar.nav.automation` | 任务创建、配置、执行记录 |
| 3 | `route` | `/knowledge` | `sidebar.nav.knowledge` | beta 徽标 |
| 4 | `route` | `/abilities` | `sidebar.nav.skills` | 旧 `/skills`、`/plugins` 已重定向到 `/abilities`（ADR-0049） |

### 3. 「更多」收纳 4 项（MORE_NAV_ITEMS）

| 顺序 | 类型 | 目标 | labelKey |
|---|---|---|---|
| 1 | `route` | `/batch-tasks` | `sidebar.nav.batchTasks` |
| 2 | `settingsTab` | `/settings/models` | `sidebar.nav.modelSettings` |
| 3 | `settingsTab` | `/settings/context` | `sidebar.nav.agentSettings` |
| 4 | `settingsTab` | `/settings/appearance` | `sidebar.nav.appearance` |

### 4. 插件工作区视图

注册的 workspace view（`sidebar: true`）按序**追加进主区导航**，路径 `/workspace/<pluginId>/<viewId>`；支持 beta / text / count 徽标（count > 99 → `99+`）。

### 5. 尺寸与交互

- 侧栏宽 **180–400px** 可拖拽（`MIN_WIDTH=180` / `MAX_WIDTH=400`），宽度写入 localStorage（`SIDEBAR_WIDTH_STORAGE_KEY`）
- `floating` 浮层模式可选；折叠走 `onCollapse`
- 「更多」弹层：`moreNavItems` / `moreLabel` / `moreOpen`；收纳项激活时「更多」高亮（`moreActive`）；`setMoreOpen` 开关
- 选中指示器：`navIndicatorBounds`（随 width / moreOpen / 当前项变化重测）
- IM 状态：`imOnline`（transport 为 online / connecting）
- 徽标：beta / text / count 归一化；count > 99 截断为 `99+`

### 6. 页面头（AppShell）

PageHeader：侧栏触发按钮、标题、左侧/右侧插槽、窗口控制（close / maximize / minimize / restore，`isMac` 判定）、narrow 模式；标题由路由推导（`appShell.routeTitles.*`）。

## 二、主题化 / 可替换契约（星轨 theme-sdk）

- **Region**：`regions.sidebar` 整体替换（props：`model` / `onOpenSession` / `classNames`）；默认 `DefaultSidebar` 为 props 驱动 view
- **Component override**：`sidebar.navItem`、`sidebar.settingsTrigger`（须兼容默认 props 与 ref）
- **Surface slots**：`sidebar.panel` / `sidebar.topBar` / `sidebar.navigation` / `sidebar.projects` / `sidebar.bottomBar`（已接）+ `sidebar.settingsMenu` / `sidebar.messageCenter`（预留）
- **classNames**：panel / topBar / topBarBrand / topBarActions / topBarClawButton / topBarCollapseButton / navigation / navItem / navItemIcon / navItemLabel / navItemBadge / navIndicator / projects / projectsToolbar / projectsList / bottomBar / bottomBarSettings / panelContent
- **三层结构**：root（尺寸/定位/圆角/基础背景/基础边框）→ decoration（`absolute inset-0 z-0 pointer-events-none overflow-visible`）→ content（`relative z-10`，不设不透明背景，只负责布局与必要裁剪）
- **SidebarModel**：`width` / `floating` / `filter` / `navItems` / `moreNavItems` / `moreLabel` / `moreOpen` / `moreActive` / `navIndicatorBounds` / `imOnline` / `setNavItemRef` / `setMoreButtonRef` + `actions`（`openNavItem` / `openClawSettings` / `setMoreOpen` / `resize` / `resizeEnd` / `collapse`）

## 三、AR 当前实现（pi-kernel panel-next）与星轨差异

> **2026-12-15 v1 已落地**（pi-kernel `adventure-brand-agent` @ `b41fae2`；桌面版 v0.7.2 随包发布）：
> 4 常驻（新会话/自动化/知识库[beta]/能力）+ 「更多」4 项（批量任务/模型设置/智能体设置/外观）+ 工作区扩展视图（邮件/智能体/场景/设计）；**pin 模型已移除**；
> 侧栏 180–400px 拖拽 + 持久化（`ar_sidebar_width`）；折叠（`ar_sidebar_collapsed`）；会话区（全部/普通/批量 + 新建会话 + 列表，`/api/sessions`）；
> 底部设置菜单（模型设置/智能体设置/外观/更多选项）+ 消息中心（`/api/notifications` + 全部已读）+ IM 状态（当前运行时未装配，如实显示）；
> 徽标 dot / count / text（requests dot · notifications count · knowledge beta）。
>
> **2026-12-15 v1.1**（pi-kernel @ `7203e1c`；桌面版 v0.7.3 随包）：**真实路由归一**（History API：`/automation`、`/knowledge`、`/abilities`、`/batch-tasks`、`/settings/models|context|appearance|more`、`/workspace/ar/email|agents|scenes|design`、`/new-session/*`；`/skills`、`/plugins` 重定向 `/abilities`；旧 `?view=<id>` 兼容；控制台 SPA 深链回退）；**token 引导**（iframe `?token=` 收进 localStorage 并清理地址栏）；**主题最小契约** `theme.ts`（`data-theme-surface` ×7 + `ShellClassNames`）。

| 维度 | 星轨（目标） | panel-next v1（12-15） | 后续迭代待办 |
|---|---|---|---|
| 导航结构 | 主区 4 项 + 更多 4 项 + 插件工作区视图 | ✅ 4 常驻 + 4 更多 + 工作区扩展视图；pin 模型已去 | AR 扩展视图归入工作区；是否保留邮件待定 |
| 侧栏宽度 | 180–400px 可拖拽 + 持久化 | ✅ `ar_sidebar_width`（180–400） | — |
| 折叠 | 有（`onCollapse`） | ✅ `ar_sidebar_collapsed` + 顶栏展开按钮 | — |
| 项目/会话区 | 有（过滤器 all/normal/batch + 新建项目 + 项目列表） | ✅ 会话区 全部/普通/批量 + 新建会话 + 列表（批量过滤诚实空态） | 项目模型（星轨项目组）后续 |
| 底部栏 | 设置菜单 + 消息中心 + IM 状态 | ✅ 设置菜单 + 消息中心（未读徽标 + 全部已读）+ IM 未装配 | 接入 IM 通道后更新状态 |
| 徽标 | beta / text / count（>99→99+） | ✅ dot / count / text（requests / notifications / beta） | — |
| 路由 | 真实路由 `/automation`、`/knowledge`、`/abilities`、`/batch-tasks`、`/settings/<tab>`、`/workspace/<pluginId>/<viewId>`、`/new-session/<cwd>` | ✅ History API 真实路径（`/settings/models|context|appearance|more`、`/workspace/ar/*`）+ 旧 `?view=` 兼容 + SPA 深链回退 | — |
| 主题契约 | region / component override / surface / classNames / 三层结构 | ✅ 最小契约：`data-theme-surface` ×7 + `ShellClassNames`（region / component override / 装饰层后续） | region / component override / ThemeSurface 装饰层 |

## 四、总原则

- **纯 Agent 底座**：无业务视图；ops / 业务清单 / 驾驶舱 / 连接 / 消息网关 / 审批队列 / **CRM 客户** 等全部移除（**不要 CRM**）
- **能力合一（ADR-0049）**：每个能力 = 一个视图 + 一套 API；`/skills`、`/plugins` 旧入口重定向 `/abilities`
- **不收业务视图**：`邮件`（AR 扩展）保留与否待定；首版按星轨 4+4 导航

## 五、落地状态与后续迭代

- **已写入 GitHub**：本文档（2026-12-15）
- **已实现 v1**：`pi-kernel/panel-next`（4+4+工作区视图、去 pin、拖拽/折叠/会话区/底栏/徽标）@ `b41fae2`（`adventure-brand-agent` 分支已推送）；构建产物在 `panel-next/dist`（v1 已重构建）
- **桌面版随包**：v0.7.2（内嵌 v1 panel-next；**内部试用版·不对外**）
- **未对齐**：Adventure Retail 桌面包（`adventure-retail/desktop` 的 `chat.html` / `panel-ui.html` / `kernel-panel.html`）仍是旧 UI → 后续按本布局落地（含任务/自动化，**不要 CRM 与业务视图**）；路由归一、主题契约（region/surface/classNames）、项目组模型后续迭代
- **legacy**：`pi-kernel/panel/index.html`（含 CRM 客户视图）为旧回退面板，后续清理或替换为新布局；桌面版 v0.7.1 起打包已剔除 `panel/**`

## 六、竞品对标与超越目标（面板做好后验收）

**指令（2026-12-15）**：面板做好后要**对标竞品、超越竞品**。
对标对象：星轨（Astravia，布局基准）、ChatGPT Desktop、DSH（DeepSeek Harness）、OpenWorkers、pi 上游。

### 1. 对齐层（must-have，与竞品持平）

| 竞品 | 要吸收的点 | 本面板验收 |
|---|---|---|
| 星轨 Astravia | 4 常驻 + 4 更多 + 插件工作区视图；侧栏 180–400 可拖拽 + 折叠；项目/会话区；底部设置菜单/消息中心/IM 状态；badge beta/text/count；theme-sdk region/surface/classNames | ⬜ 按第三章差异表落地 |
| ChatGPT Desktop | NSIS 安装器 + 首跑向导 + 自动更新 + 聊天式主视图 | 安装器 ✅ v0.7.x；首跑向导 ✅；自动更新 ⬜；签名仅正式版需要（试用版不签） |
| DSH | 审批/权限弹窗、subagent 管理、goal/schedule/jobs | 审批 ✅；任务/自动化面板化 ⬜；goal/schedule 可见性 ⬜ |
| OpenWorkers | SSE 实时日志、多租户、cron | SSE ✅；多租户 v1 ✅；cron 在脚本层（面板化 ⬜） |

### 2. 超越层（差异化，竞品没有或弱）

- **任务/自动化面板化**：面板内直接创建 / 配置 / 查看执行记录（durable 任务图 v2 + Swarm v1 + Windows cron）
- **双引擎 L1/L2 物理隔离**：读/写分离，均禁 bash（安全硬编码在启动器层）
- **本地数据主权**：SQLite 本地、无云依赖；崩溃恢复 / 检查点续跑
- **模型无关**：任意 provider / BYO key / 本地模型（ChatGPT Desktop 只有 GPT、DSH 绑 DeepSeek 通道）
- **技能知识包分发**：14 packs 内置 + capability 台账 / 数据纪律（每事实带来源 + 核验日期 + UNVERIFIED 显式）
- **多租户 v1**：`-Tenant <name>` 会话/数据隔离
- **纯 Agent 底座**：无 CRM / 业务视图，业务能力全部通过技能包注入（星轨带业务页，AR 更纯）
- **免月费**：对照 ChatGPT Desktop $20/月

### 3. 验收清单（面板 v1 迭代）

- [x] 侧栏 4 常驻 + 4 更多 + 工作区扩展视图（去 pin 模型）—— panel-next v1 @ b41fae2
- [x] 侧栏 180–400px 可拖拽 + 持久化；折叠；会话区（全部/普通/批量）；底部设置菜单/消息中心/IM；badge dot/count/text
- [x] 任务 / 自动化 面板可操作（创建 / 配置 / 执行记录 / 运行历史）—— AutomationPage 接线 `/api/tasks`（GET 列表 + POST 创建 / 重跑）
- [x] 无 CRM / 业务视图 —— panel-next 0 CRM；legacy `panel/**` 已从桌面版打包剔除（v0.7.1）；v0.7.2 随包 panel-next v1
- [x] 竞品对比表 / 对比图更新为面板 v1 版本，并重新标核验日期 —— draw-compare.ps1 更新（UI Form: `Astravia sidebar 4+4 (v1)`、Scheduled Tasks: `durable cron (Automation UI)`、Signing: `Unsigned (trial; no cert)`、NSIS `v0.7.2 trial`），PNG 已重绘（2026-12-15）

### 4. 纪律

- 竞品能力判断沿用 `research/` 下 12-13 案头结论（未安装实测、Stars 为约数）；面板 v1 完成后需重新核实并标注日期
- 不把「内核 / 脚本层能力」写成「面板功能」——验收以实际 UI 为准
