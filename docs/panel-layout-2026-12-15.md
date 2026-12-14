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

| 维度 | 星轨（目标） | panel-next（现） | 后续迭代待办 |
|---|---|---|---|
| 导航结构 | 主区 4 项 + 更多 4 项 + 插件工作区视图 | 13 视图 + **pin 模型**（默认置顶 4 项：新会话/能力/智能体/设计；上限 5；`ar_nav_pins`） | 去掉 pin 模型，改为「4 常驻 + 4 更多」；AR 扩展视图（邮件/智能体/场景/设计/更多选项）需决定归属 |
| 侧栏宽度 | 180–400px 可拖拽 + 持久化 | 固定 232px | 加拖拽 / 持久化 |
| 折叠 | 有（`onCollapse`） | 无 | 补 |
| 项目/会话区 | 有（过滤器 all/normal/batch + 新建项目 + 项目列表） | 无 | 补会话列表 |
| 底部栏 | 设置菜单 + 消息中心 + IM 状态 | 仅版本号 | 补 |
| 徽标 | beta / text / count（>99→99+） | dot / count（requests / notifications） | 对齐语义 |
| 路由 | 真实路由 `/automation`、`/knowledge`、`/abilities`、`/batch-tasks`、`/settings/<tab>`、`/workspace/<pluginId>/<viewId>`、`/new-session/<cwd>` | `?view=<id>` | 后续归一 |
| 主题契约 | region / component override / surface / classNames / 三层结构 | 无 | 后续 |

## 四、总原则

- **纯 Agent 底座**：无业务视图；ops / 业务清单 / 驾驶舱 / 连接 / 消息网关 / 审批队列 / **CRM 客户** 等全部移除（**不要 CRM**）
- **能力合一（ADR-0049）**：每个能力 = 一个视图 + 一套 API；`/skills`、`/plugins` 旧入口重定向 `/abilities`
- **不收业务视图**：`邮件`（AR 扩展）保留与否待定；首版按星轨 4+4 导航

## 五、落地状态与后续迭代

- **已写入 GitHub**：本文档（2026-12-15）
- **已实现（骨架）**：`pi-kernel/panel-next`（13 视图 + pin + 更多 + 徽标），构建产物在 `panel-next/dist`
- **未对齐**：Adventure Retail 桌面包（`adventure-retail/desktop` 的 `chat.html` / `panel-ui.html` / `kernel-panel.html`）仍是旧 UI，且无「任务 / 自动化」操作入口 → 按本布局落地（含任务/自动化，**不要 CRM 与业务视图**）
- **legacy**：`pi-kernel/panel/index.html`（含 CRM 客户视图）为旧回退面板，后续清理或替换为新布局
