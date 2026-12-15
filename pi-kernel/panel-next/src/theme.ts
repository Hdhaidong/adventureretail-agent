/**
 * 星轨 theme-sdk 契约的最小落点（面板 v1.1）：
 * - surface slots：侧栏各分区带 `data-theme-surface`，供主题装饰层/样式挂钩
 * - classNames：调用方按分区注入额外样式类（低成本定制，对齐星轨 SidebarClassNames）
 * - region / component override（整栏/单组件替换）为后续迭代
 */
export type ThemeSurfaceSlot =
  | 'sidebar.panel'
  | 'sidebar.topBar'
  | 'sidebar.navigation'
  | 'sidebar.projects'
  | 'sidebar.bottomBar'
  | 'sidebar.settingsMenu'
  | 'sidebar.messageCenter'

export interface ShellClassNames {
  panel?: string
  panelContent?: string
  topBar?: string
  topBarBrand?: string
  topBarCollapseButton?: string
  navigation?: string
  navItem?: string
  navIndicator?: string
  projects?: string
  projectsToolbar?: string
  projectsList?: string
  bottomBar?: string
  bottomBarSettings?: string
  settingsMenu?: string
  messageCenter?: string
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}
