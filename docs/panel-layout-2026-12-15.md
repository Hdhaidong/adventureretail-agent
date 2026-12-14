# 面板布局 · 对齐星轨（Astravia）

**日期**：2026-12-15
**范围**：Adventure Retail agent 桌面面板（PI DUA / pi-kernel `panel-next`）
**对齐对象**：星轨（Astravia，`maomaochong-ai/open-astravia`）`theme-sdk/sidebar` 规格 + ADR-0049 能力合一
**事实源**（2026-12-15 实读）：
- `D:\Hdhaidong-dev\pi-kernel\panel-next\src\navigation.ts`（ALL_NAV / DEFAULT_PINS / PIN_LIMIT / VIEW_META）
- `D:\Hdhaidong-dev\pi-kernel\panel-next\src\AppShell.tsx`（侧栏、pin、更多弹层、徽标）
- `D:\Hdhaidong-dev\pi-kernel\panel-next\src\App.tsx`（视图路由）
- `D:\Hdhaidong-dev\pi-kernel\panel-next\src\index.css`（骨架尺寸）
- `D:\Hdhaidong-dev\pi-kernel\docs\audit-openworker-pimono-gap-v1-20261028.md`（星轨身份：Astravia）

## 一、总原则

- **纯 Agent 底座**：无业务视图；ops / 业务清单 / 驾驶舱 / 连接 / 消息网关 / 审批队列 / **CRM 客户** 等全部移除（**不要 CRM**）
- **能力合一（ADR-0049）**：每个能力 = 一个视图 + 一套 API
- **侧栏 pin 模型**：置顶区上限 **5 项**（`PIN_LIMIT`），「新会话」锁定置顶；其余收纳进「更多」弹层，可在弹层里 pin / unpin
- **视图路由**：URL `?view=<id>`（默认 `chat`，`chat` 时该参数省略，history.replaceState 更新）

## 二、侧栏结构（宽 232px，flex 纵向）

1. **品牌区**：方形标记 `AR` + `Adventure Retail` / `Console`；底部分隔线
2. **置顶导航**：默认 4 项（见下）；`chat` 锁定不可取消；达 `PIN_LIMIT` 后其余项 pin 按钮禁用；置顶数组存 `localStorage['ar_nav_pins']`，读取时过滤非法项并强制含 `chat`、截断到上限
3. **「更多」弹层**（宽 264px）：未置顶项列表（图标 + 名称 + 一行 hint + 徽标）+ 右侧 pin 按钮；点击弹层外或按 Esc 关闭
4. **底栏**：版本号（`app-sidebar-footer`）

## 三、导航全集（13 项，顺序即 ALL_NAV）

| # | 视图 id | 名称 | 说明 | 默认置顶 |
|---|--------|------|------|---------|
| 1 | `chat` | 新会话 | 开始新的对话 | ✅（锁定） |
| 2 | `automation` | 自动化 | 任务创建、配置、部署与执行记录 | — |
| 3 | `email` | 邮件 | 草稿审批、模板库与收发渠道（外发一律经人工确认） | — |
| 4 | `batch` | 批量任务 | 项目列表、项目统计与任务卡片操作 | — |
| 5 | `knowledge` | 知识库 | 资料库、文件内容、整理状态与整理设置 | — |
| 6 | `capabilities` | 能力 | Skill 安装、启停、创建与发布（skills-manifest 对齐星轨） | ✅ |
| 7 | `agents` | 智能体 | Persona 数字员工：切换当前角色与规则 | ✅ |
| 8 | `scenes` | 场景 | 场景列表、详情与调用 | — |
| 9 | `design` | 设计 | 设计主入口 | ✅ |
| 10 | `model-settings` | 模型设置 | 服务商、模型目录与模型传输方式 | — |
| 11 | `agent-settings` | 智能体设置 | 个性化、图片、扩展与运行时配置 | — |
| 12 | `appearance` | 外观 | 语言、模式、主题、装饰、侧栏与指针 | — |
| 13 | `more-options` | 更多选项 | 未占据固定侧栏位置的扩展页面入口 | — |

默认置顶：`chat` / `capabilities` / `agents` / `design`（`DEFAULT_PINS`，对齐星轨默认四项）。

## 四、徽标（SidebarNavBadge 规格）

- 形态：`dot`（圆点）/ `count`（数字）/ `text`（文本）× 色调：`accent` / `danger` / `warning`
- 数据源：
  - `/api/requests` → 待处理请求：有数据时 `dot` + `danger`
  - `/api/notifications` → 未读站内信：`count` + `accent`（>99 显示 `99+`）
- 数据每 60s 轮询刷新（`setInterval`）

## 五、主区

- **顶部栏**（`app-topbar`，高 52px）：当前视图标题
- **内容区**（`app-content` / `#main`，padding 26px）：每视图一个 `*Page`，统一 `PageShell`（title + description + 内容）
- 通用页面容器 `.page` 最大宽 1080px、居中

## 六、主题 / 样式

- 深色默认（`rgba(255,255,255,0.02~0.08)` 分隔线体系）；启动时 `applyAppearance(readAppearance())` 应用外观设置
- 骨架尺寸：侧栏 232px / 更多弹层 264px / 顶栏 52px / 内容 padding 26px / 页面最大宽 1080px

## 七、落地状态与后续迭代

- **已实现**：`pi-kernel/panel-next` 源码即按本布局（13 视图 + pin + 更多 + 徽标）；构建产物在 `panel-next/dist`（需 `npm run build` 重新构建）
- **未对齐**：Adventure Retail 桌面包（`adventure-retail/desktop` 的 `chat.html` / `panel-ui.html` / `kernel-panel.html`）仍是旧 UI，且无「任务 / 自动化」操作入口 → **后续迭代**：按本布局接入（侧栏 13 视图 + pin + 更多，含任务/自动化；**不要 CRM 与业务视图**）
- **legacy**：`pi-kernel/panel/index.html`（含 CRM 客户视图）为旧回退面板，后续清理或替换为新布局
