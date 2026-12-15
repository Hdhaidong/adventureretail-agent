import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ALL_NAV, MORE_NAV, PRIMARY_NAV, SETTINGS_NAV, WORKSPACE_NAV, type NavBadge, type NavItem, type View } from './navigation'
import { NavIcon } from './icon'
import { useApi } from './hooks'
import { api, type NotificationsResponse, type RequestsResponse, type SessionsResponse } from './api'
import { cx, type ShellClassNames } from './theme'

const WIDTH_KEY = 'ar_sidebar_width'
const COLLAPSE_KEY = 'ar_sidebar_collapsed'
const MIN_WIDTH = 180
const MAX_WIDTH = 400
const DEFAULT_WIDTH = 232

function clampWidth(w: number): number {
  if (!Number.isFinite(w)) return DEFAULT_WIDTH
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w)))
}

function readWidth(): number {
  try {
    return clampWidth(Number(localStorage.getItem(WIDTH_KEY) ?? DEFAULT_WIDTH))
  } catch {
    return DEFAULT_WIDTH
  }
}

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

interface AppShellProps {
  view: View
  onNavigate: (view: View) => void
  children: ReactNode
  /** 星轨 theme-sdk classNames 契约（可选） */
  classNames?: ShellClassNames
}

/**
 * 面板壳 v1（对齐星轨 Astravia theme-sdk/sidebar 规格）：
 * 顶栏（折叠 + 品牌）/ 4 常驻导航 + 工作区扩展视图 + 「更多」4 收纳（批量任务 + 设置直达）
 * / 会话区（全部·普通·批量 + 新建会话）/ 底栏（设置菜单 + IM 状态 + 版本 + 消息中心）
 * 侧栏 180–400px 可拖拽 + 持久化，可折叠（持久化）。
 */
export function AppShell({ view, onNavigate, children, classNames }: AppShellProps) {
  const [width, setWidth] = useState<number>(readWidth)
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsed)
  const [moreOpen, setMoreOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [filter, setFilter] = useState<'all' | 'normal' | 'batch'>('all')
  const [dragging, setDragging] = useState(false)
  const widthRef = useRef(width)
  widthRef.current = width
  const dragStart = useRef<{ x: number; w: number } | null>(null)
  const moreRef = useRef<HTMLDivElement | null>(null)
  const settingsRef = useRef<HTMLDivElement | null>(null)
  const notifRef = useRef<HTMLDivElement | null>(null)

  // 徽标/会话数据源（只读投影）
  const requests = useApi<RequestsResponse>('/api/requests')
  const notifications = useApi<NotificationsResponse>('/api/notifications')
  const sessions = useApi<SessionsResponse>('/api/sessions')

  useEffect(() => {
    const timer = setInterval(() => {
      requests.reload()
      notifications.reload()
      sessions.reload()
    }, 60000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 侧栏拖拽调宽（180–400）
  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      const s = dragStart.current
      if (!s) return
      setWidth(clampWidth(s.w + (e.clientX - s.x)))
    }
    const onUp = () => {
      setDragging(false)
      try {
        localStorage.setItem(WIDTH_KEY, String(widthRef.current))
      } catch {
        /* ignore */
      }
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
  }, [dragging])

  // 折叠持久化
  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [collapsed])

  // 弹层：点击外部或 Esc 关闭
  useEffect(() => {
    if (!moreOpen && !settingsOpen && !notifOpen) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (moreOpen && moreRef.current && !moreRef.current.contains(target)) setMoreOpen(false)
      if (settingsOpen && settingsRef.current && !settingsRef.current.contains(target)) setSettingsOpen(false)
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false)
        setSettingsOpen(false)
        setNotifOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [moreOpen, settingsOpen, notifOpen])

  const pendingRequests = requests.data?.requests?.length ?? 0
  const unreadNotifications = notifications.data?.counts?.unread ?? 0
  const sessionList = sessions.data?.sessions ?? []
  // 当前 /api/sessions 无类型字段：批量会话过滤保持诚实空态（不伪造数据）
  const filteredSessions = filter === 'batch' ? [] : sessionList

  const badgeOf = (item: NavItem): NavBadge | null => {
    if (item.beta) return { kind: 'text', tone: 'accent', value: 'beta' }
    if (item.badgeKey === 'requests') return pendingRequests > 0 ? { kind: 'dot', tone: 'danger' } : null
    if (item.badgeKey === 'notifications') {
      return unreadNotifications > 0
        ? { kind: 'count', tone: 'accent', value: unreadNotifications > 99 ? '99+' : unreadNotifications }
        : null
    }
    return null
  }

  const renderBadge = (item: NavItem) => {
    const badge = badgeOf(item)
    if (!badge) return null
    if (badge.kind === 'dot') return <span className={`nav-badge nav-badge-dot ${badge.tone}`} aria-label="有待处理项" />
    return <span className={`nav-badge ${badge.tone}`}>{badge.value}</span>
  }

  const go = (next: View) => {
    setMoreOpen(false)
    setSettingsOpen(false)
    setNotifOpen(false)
    onNavigate(next)
  }

  const currentLabel = ALL_NAV.find((item) => item.id === view)?.label ?? ''
  const isMoreChild = MORE_NAV.some((item) => item.id === view)

  const renderNavButton = (item: NavItem) => (
    <button
      key={item.id}
      type="button"
      className={cx('app-nav-item', view === item.id && 'is-active', classNames?.navItem)}
      onClick={() => go(item.id)}
      aria-current={view === item.id ? 'page' : undefined}
    >
      <span className="app-nav-icon" aria-hidden>
        <NavIcon name={item.icon} />
      </span>
      <span className="app-nav-label">{item.label}</span>
      {renderBadge(item)}
    </button>
  )

  const markAllRead = async () => {
    try {
      await api.post('/api/notifications/read-all', {})
      notifications.reload()
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="app-shell">
      {!collapsed && (
        <>
          <aside className={cx('app-sidebar', classNames?.panel)} style={{ width }} data-theme-surface="sidebar.panel">
            <div className={cx('app-sidebar-top', classNames?.topBar)} data-theme-surface="sidebar.topBar">
              <button type="button" className={cx('app-icon-btn', classNames?.topBarCollapseButton)} title="折叠侧栏" onClick={() => setCollapsed(true)}>
                <NavIcon name="collapse" size={16} />
              </button>
              <div className={cx('app-brand', classNames?.topBarBrand)}>
                <div className="app-brand-mark">AR</div>
                <div className="app-brand-text">
                  <span className="app-brand-name">Adventure Retail</span>
                  <span className="app-brand-sub">Console</span>
                </div>
              </div>
            </div>

            <nav className={cx('app-nav', classNames?.navigation)} aria-label="主导航" data-theme-surface="sidebar.navigation">
              {PRIMARY_NAV.map(renderNavButton)}
              <div className="app-nav-divider">
                <span>工作区</span>
              </div>
              {WORKSPACE_NAV.map(renderNavButton)}
              <div className="app-nav-more-wrap" ref={moreRef}>
                <button
                  type="button"
                  className={`app-nav-item ${moreOpen || isMoreChild ? 'is-active' : ''}`}
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={moreOpen}
                >
                  <span className="app-nav-icon" aria-hidden>
                    <NavIcon name="more" />
                  </span>
                  <span className="app-nav-label">更多</span>
                </button>
                {moreOpen && (
                  <div className="app-more-popover" role="menu" aria-label="更多入口">
                    {MORE_NAV.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        className={`app-more-item ${view === item.id ? 'is-active' : ''}`}
                        onClick={() => go(item.id)}
                      >
                        <span className="app-more-icon" aria-hidden>
                          <NavIcon name={item.icon} size={17} />
                        </span>
                        <span className="app-more-text">
                          <span className="app-more-label">{item.label}</span>
                          <span className="app-more-hint">{item.hint}</span>
                        </span>
                        {renderBadge(item)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </nav>

            <div className={cx('app-sessions', classNames?.projects)} data-theme-surface="sidebar.projects">
              <div className="app-sessions-head">
                <span>会话</span>
                <button type="button" className="app-icon-btn" title="新建会话" onClick={() => go('chat')}>
                  <NavIcon name="chat" size={15} />
                </button>
              </div>
              <div className={cx('app-session-filters', classNames?.projectsToolbar)} role="tablist" aria-label="会话过滤">
                {(['all', 'normal', 'batch'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`app-session-filter ${filter === f ? 'is-active' : ''}`}
                    onClick={() => setFilter(f)}
                  >
                    {f === 'all' ? '全部' : f === 'normal' ? '普通' : '批量'}
                  </button>
                ))}
              </div>
              <div className={cx('app-session-list', classNames?.projectsList)}>
                {sessions.loading && <p className="app-session-note">读取中…</p>}
                {sessions.error && <p className="app-session-note app-session-err">{sessions.error}</p>}
                {!sessions.loading && !sessions.error && filteredSessions.length === 0 && (
                  <p className="app-session-note">{filter === 'batch' ? '暂无批量会话' : '暂无历史会话'}</p>
                )}
                {filteredSessions.map((s) => (
                  <button key={s.id} type="button" className="app-session-item" onClick={() => go('chat')} title={s.preview}>
                    <span className="app-session-id">#{s.id}</span>
                    <span className="app-session-preview">{s.preview || '(空会话)'}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className={cx('app-sidebar-bottom', classNames?.bottomBar)} data-theme-surface="sidebar.bottomBar">
              <div className="app-pop-wrap" ref={settingsRef}>
                <button
                  type="button"
                  className="app-icon-btn"
                  title="设置"
                  aria-haspopup="menu"
                  aria-expanded={settingsOpen}
                  onClick={() => setSettingsOpen((v) => !v)}
                >
                  <NavIcon name="settings" size={16} />
                </button>
                {settingsOpen && (
                  <div className={cx('app-more-popover app-bottom-popover', classNames?.settingsMenu)} role="menu" aria-label="设置菜单" data-theme-surface="sidebar.settingsMenu">
                    {SETTINGS_NAV.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        className={`app-more-item ${view === item.id ? 'is-active' : ''}`}
                        onClick={() => go(item.id)}
                      >
                        <span className="app-more-icon" aria-hidden>
                          <NavIcon name={item.icon} size={17} />
                        </span>
                        <span className="app-more-text">
                          <span className="app-more-label">{item.label}</span>
                          <span className="app-more-hint">{item.hint}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <span className="app-im" title="IM 通道未装配（当前运行时未提供 IM 网关）">
                <span className="app-im-dot" />
                IM 未装配
              </span>
              <span className="app-sidebar-version">v1.3.0</span>
              <div className="app-pop-wrap" ref={notifRef}>
                <button
                  type="button"
                  className="app-icon-btn app-bell"
                  title="消息中心"
                  aria-haspopup="dialog"
                  aria-expanded={notifOpen}
                  onClick={() => setNotifOpen((v) => !v)}
                >
                  <NavIcon name="bell" size={16} />
                  {unreadNotifications > 0 && (
                    <span className="nav-badge accent app-bell-count">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>
                  )}
                </button>
                {notifOpen && (
                  <div className={cx('app-more-popover app-bottom-popover app-notif-popover', classNames?.messageCenter)} role="dialog" aria-label="消息中心" data-theme-surface="sidebar.messageCenter">
                    <div className="app-notif-head">
                      <span>消息中心</span>
                      <button type="button" className="app-link-btn" onClick={markAllRead}>
                        全部已读
                      </button>
                    </div>
                    {notifications.loading && <p className="app-session-note">读取中…</p>}
                    {notifications.data && notifications.data.notifications.length === 0 && (
                      <p className="app-session-note">暂无通知</p>
                    )}
                    {notifications.data?.notifications.slice(0, 8).map((n) => (
                      <div key={n.id} className={`app-notif-item${n.readAt ? ' is-read' : ''}`}>
                        <span className="app-notif-title">{n.title}</span>
                        {n.body && <span className="app-notif-body">{n.body}</span>}
                      </div>
                    ))}
                    <button type="button" className="app-link-btn" onClick={() => go('more-options')}>
                      查看全部通知 →
                    </button>
                  </div>
                )}
              </div>
            </div>
          </aside>
          <div
            className="app-sidebar-resizer"
            role="separator"
            aria-orientation="vertical"
            title="拖拽调整侧栏宽度"
            onMouseDown={(e) => {
              e.preventDefault()
              dragStart.current = { x: e.clientX, w: width }
              setDragging(true)
            }}
          />
        </>
      )}

      <div className="app-main">
        <header className="app-topbar">
          {collapsed && (
            <button type="button" className="app-icon-btn" title="展开侧栏" onClick={() => setCollapsed(false)}>
              <NavIcon name="expand" size={16} />
            </button>
          )}
          <span className="app-topbar-title">{currentLabel}</span>
        </header>
        <main className="app-content" id="main">
          {children}
        </main>
      </div>
    </div>
  )
}
