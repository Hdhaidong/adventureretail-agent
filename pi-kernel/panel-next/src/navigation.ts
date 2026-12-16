import type { IconName } from './icon'

/**
 * 视图与导航（对齐星轨 Astravia `theme-sdk/sidebar` 规格 + ADR-0049 能力合一）：
 * - 纯 Agent 底座：无业务视图（ops / CRM 已移除）
 * - 侧栏结构：4 常驻（新会话锁定）/ 4 更多（批量任务 + 模型设置 + 智能体设置 + 外观）
 *   + 工作区扩展视图（等价星轨插件工作区视图，按序追加进主区导航）
 * - 底部：设置菜单 / 消息中心 / IM 状态
 * - SidebarNavBadge 规格：text / count / dot × accent / danger / warning
 */
export type View =
  | 'chat'
  | 'capabilities'
  | 'agents'
  | 'design'
  | 'automation'
  | 'email'
  | 'knowledge'
  | 'batch'
  | 'scenes'
  | 'credentials'
  | 'documents'
  | 'artifacts'
  | 'channels'
  | 'model-settings'
  | 'agent-settings'
  | 'appearance'
  | 'more-options'

export type BadgeKind = 'dot' | 'count' | 'text'
export type BadgeTone = 'accent' | 'danger' | 'warning'

/** 星轨 SidebarNavBadge 规格：dot 圆点 / count 数字 / text 文本 */
export interface NavBadge {
  kind: BadgeKind
  tone: BadgeTone
  value?: string | number
}

export interface NavItem {
  id: View
  label: string
  icon: IconName
  hint: string
  /** 徽标数据源键：AppShell 拉取投影后按此填充 */
  badgeKey?: 'requests' | 'notifications'
  /** 固定文本徽标（星轨 beta 规格） */
  beta?: boolean
}

/** 常驻导航 4 项（星轨 PRIMARY_NAV_ITEMS：新会话 / 自动化 / 知识库 / 能力） */
export const PRIMARY_NAV: NavItem[] = [
  { id: 'chat', label: '新会话', icon: 'chat', hint: '开始新的对话' },
  { id: 'automation', label: '任务管理', icon: 'automation', hint: '任务创建、执行/取消与执行记录', badgeKey: 'requests' },
  { id: 'knowledge', label: '知识库', icon: 'knowledge', hint: '资料库、文件内容与整理', beta: true },
  { id: 'capabilities', label: '能力', icon: 'capabilities', hint: 'Skill 安装、启停与配置' },
]

/** 「更多」收纳 4 项（星轨 MORE_NAV_ITEMS） */
export const MORE_NAV: NavItem[] = [
  { id: 'batch', label: '批量任务', icon: 'batch', hint: '项目、统计与任务卡片' },
  { id: 'model-settings', label: '模型设置', icon: 'model-settings', hint: '服务商、模型目录与传输方式' },
  { id: 'agent-settings', label: '智能体设置', icon: 'agent-settings', hint: '个性化、图片、扩展与运行时' },
  { id: 'appearance', label: '外观', icon: 'appearance', hint: '语言、模式、主题与装饰' },
]

/** 工作区扩展视图（等价星轨插件工作区视图：按序追加进主区导航） */
export const WORKSPACE_NAV: NavItem[] = [
  { id: 'email', label: '邮件', icon: 'email', hint: '草稿审批、模板库与收发渠道（外发一律经人工确认）' },
  { id: 'agents', label: '智能体', icon: 'agents', hint: 'Persona 数字员工：切换当前角色与规则' },
  { id: 'credentials', label: '凭据', icon: 'capabilities', hint: '凭据脱敏清单（零密文；全值仅宿主服务面）' },
  { id: 'documents', label: '文档', icon: 'knowledge', hint: '命名文档、修订历史与全文读回' },
  { id: 'artifacts', label: '产物', icon: 'batch', hint: '产出物台账：落盘 + sha256 完整性' },
  { id: 'channels', label: '消息频道', icon: 'bell', hint: '渠道目录、消息读回与模拟入站（真实渠道走 webhook 验签同链）' },
  { id: 'scenes', label: '场景', icon: 'scenes', hint: '场景列表、详情与调用' },
  { id: 'design', label: '设计', icon: 'design', hint: '设计主入口' },
]

/** 底部设置菜单入口（齿轮）：模型设置 / 智能体设置 / 外观 / 更多选项 */
export const SETTINGS_NAV: NavItem[] = [
  { id: 'model-settings', label: '模型设置', icon: 'model-settings', hint: '服务商、模型目录与传输方式' },
  { id: 'agent-settings', label: '智能体设置', icon: 'agent-settings', hint: '个性化、图片、扩展与运行时' },
  { id: 'appearance', label: '外观', icon: 'appearance', hint: '语言、模式、主题与装饰' },
  { id: 'more-options', label: '更多选项', icon: 'more-options', hint: '权限请求、通知与连接' },
]

/** 全部视图（含仅在设置菜单出现的 more-options） */
export const ALL_NAV: NavItem[] = [
  ...PRIMARY_NAV,
  ...WORKSPACE_NAV,
  ...MORE_NAV,
  { id: 'more-options', label: '更多选项', icon: 'more-options', hint: '未占据固定侧栏位置的扩展页面入口' },
]

/** 视图标题与描述（页面壳与文档用） */
export const VIEW_META: Record<View, { title: string; description: string }> = {
  chat: { title: '新会话', description: '开始新的对话' },
  capabilities: { title: '能力', description: 'Skill 安装、启停、创建与发布（skills-manifest 对齐星轨）' },
  agents: { title: '智能体', description: 'Persona 数字员工：切换当前角色与规则（OpenWorker manifest 范式）' },
  design: { title: '设计', description: '设计主入口' },
  automation: { title: '任务管理', description: '任务创建、队列管理、执行/取消与执行记录' },
  email: { title: '邮件', description: '草稿审批、模板库与收发渠道（外发一律经人工确认）' },
  credentials: { title: '凭据', description: '凭据脱敏清单（零密文；全值仅宿主服务面）' },
  documents: { title: '文档', description: '命名文档、修订历史与全文读回' },
  artifacts: { title: '产物', description: '产出物台账：落盘 + sha256 完整性' },
  channels: { title: '消息频道', description: '渠道目录、消息读回与模拟入站（真实渠道走 webhook 验签同链）' },
  knowledge: { title: '知识库', description: '资料库、文件内容、整理状态与整理设置' },
  batch: { title: '批量任务', description: '项目列表、项目统计与任务卡片操作' },
  scenes: { title: '场景', description: '场景列表、详情与调用' },
  'model-settings': { title: '模型设置', description: '服务商、模型目录与模型传输方式' },
  'agent-settings': { title: '智能体设置', description: '个性化、图片、扩展功能与运行时配置' },
  appearance: { title: '外观', description: '语言、模式、主题、装饰、侧栏与指针' },
  'more-options': { title: '更多选项', description: '未占据固定侧栏位置的扩展页面入口' },
}
