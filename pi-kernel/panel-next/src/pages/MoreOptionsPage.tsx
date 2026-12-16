import { useState } from 'react'
import { api, RequestsResponse, NotificationsResponse, ConnectionsResponse } from '../api'
import { useApi } from '../hooks'
import { PageShell } from './PageShell'

function levelTag(level: string): string {
  if (level === 'error' || level === 'critical') return 'tag tag-err'
  if (level === 'warn' || level === 'warning') return 'tag tag-warn'
  return 'tag tag-ok'
}

export default function MoreOptionsPage() {
  const requests = useApi<RequestsResponse>('/api/requests')
  const notifications = useApi<NotificationsResponse>('/api/notifications')
  const connections = useApi<ConnectionsResponse>('/api/connections')
  const [readError, setReadError] = useState<string | null>(null)
  const [marking, setMarking] = useState(false)

  async function markAllRead() {
    setMarking(true)
    setReadError(null)
    try {
      await api.post('/api/notifications/read-all', {})
      notifications.reload()
    } catch (err) {
      setReadError(err instanceof Error ? err.message : String(err))
    } finally {
      setMarking(false)
    }
  }

  return (
    <PageShell title="更多选项" description="未占据固定侧栏位置的扩展页面入口">
      <div className="zone">
        <h2 className="zone-title">权限请求</h2>
        <div className="zone-actions">
          <button type="button" className="btn" onClick={requests.reload}>
            刷新
          </button>
        </div>
        {requests.loading && <p className="empty-note">读取中…</p>}
        {requests.error && <p className="empty-note empty-err">{requests.error}</p>}
        {requests.data && !requests.data.enabled && (
          <p className="empty-note">权限请求模块未装配（当前运行时未启用该模块）。</p>
        )}
        {requests.data?.enabled && requests.data.requests.length === 0 && (
          <p className="empty-note">暂无待处理权限请求。</p>
        )}
        {requests.data?.enabled && requests.data.requests.length > 0 && (
          <table className="kv-table">
            <thead>
              <tr>
                <th>请求</th>
                <th>会话</th>
                <th>状态</th>
                <th>提示</th>
              </tr>
            </thead>
            <tbody>
              {requests.data.requests.map((req, i) => (
                <tr key={req.id ?? i}>
                  <td>{req.id ?? '—'}</td>
                  <td>{req.sessionId ?? '—'}</td>
                  <td>
                    <span className={req.status === 'pending' ? 'tag tag-warn' : 'tag'}>{req.status ?? '—'}</span>
                  </td>
                  <td>{req.prompt ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {requests.data?.unattended && requests.data.unattended.length > 0 && (
          <details className="zone-details">
            <summary>无人值守名单（{requests.data.unattended.length}）</summary>
            <div className="chip-wrap">
              {requests.data.unattended.map((name) => (
                <span key={name} className="chip">
                  {name}
                </span>
              ))}
            </div>
          </details>
        )}
        <p className="empty-note">权限审批经同步闸门处理，当前运行时未提供独立裁决端点，此处仅作证据记录。</p>
      </div>

      <div className="zone">
        <h2 className="zone-title">通知</h2>
        <div className="zone-actions">
          <button type="button" className="btn" onClick={notifications.reload}>
            刷新
          </button>
          <button type="button" className="btn btn-primary" onClick={markAllRead} disabled={marking}>
            {marking ? '标记中…' : '全部标记已读'}
          </button>
        </div>
        {readError && <p className="empty-note empty-err">{readError}</p>}
        {notifications.loading && <p className="empty-note">读取中…</p>}
        {notifications.error && <p className="empty-note empty-err">{notifications.error}</p>}
        {notifications.data && !notifications.data.enabled && (
          <p className="empty-note">通知模块未装配（当前运行时未启用该模块）。</p>
        )}
        {notifications.data?.enabled && notifications.data.notifications.length === 0 && (
          <p className="empty-note">暂无通知。</p>
        )}
        {notifications.data?.enabled && notifications.data.notifications.length > 0 && (
          <ul className="notif-list">
            {notifications.data.notifications.map((n) => (
              <li key={n.id} className={`notif-item glass${n.readAt ? ' read' : ''}`}>
                <div className="notif-head">
                  <span className={levelTag(n.level)}>{n.level}</span>
                  <span className="notif-title">{n.title}</span>
                  <span className="notif-time">{n.readAt ? '已读' : '未读'}</span>
                </div>
                {n.body && <p className="notif-body">{n.body}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="zone">
        <h2 className="zone-title">连接</h2>
        <div className="zone-actions">
          <button type="button" className="btn" onClick={connections.reload}>
            刷新
          </button>
        </div>
        {connections.loading && <p className="empty-note">读取中…</p>}
        {connections.error && <p className="empty-note empty-err">{connections.error}</p>}
        {connections.data && !connections.data.enabled && (
          <p className="empty-note">连接模块未装配（当前运行时未启用该模块）。</p>
        )}
        {connections.data?.enabled && connections.data.connections.length === 0 && (
          <p className="empty-note">暂无已登记连接。</p>
        )}
        {connections.data?.enabled && connections.data.connections.length > 0 && (
          <table className="kv-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>类型</th>
                <th>账号</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {connections.data.connections.map((c, i) => (
                <tr key={c.id ?? i}>
                  <td>{c.name ?? c.id}</td>
                  <td>{c.kind ?? '—'}</td>
                  <td>{c.account ?? '—'}</td>
                  <td>
                    <span className={c.healthy ? 'tag tag-ok' : 'tag tag-warn'}>{c.status ?? (c.healthy ? '正常' : '—')}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="empty-note">新建连接为宿主侧操作，控制台仅呈现登记状态。</p>
      </div>
    </PageShell>
  )
}
