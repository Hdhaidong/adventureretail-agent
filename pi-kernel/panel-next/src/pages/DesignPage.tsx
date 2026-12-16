import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import type { OverviewResponse } from '../api'

/** 设计页：运行时总览（品牌、调度、用量摘要） */
export default function DesignPage() {
  const overview = useApi<OverviewResponse>('/api/overview')
  const usageRows = overview.data?.usage?.summary
    ? Object.entries(overview.data.usage.summary)
    : []

  return (
    <PageShell title="设计" description="当前运行时总览与用量摘要。">
      {overview.loading && <p className="empty-note">读取中…</p>}
      {overview.error && <p className="empty-note empty-err">{overview.error}</p>}
      {overview.data && (
        <>
          <div className="stat-row">
            <div className="stat-card glass">
              <span className="stat-value">{overview.data.brand ?? '—'}</span>
              <span className="stat-label">品牌</span>
            </div>
            <div className="stat-card glass">
              <span className="stat-value">{overview.data.scheduling ?? '—'}</span>
              <span className="stat-label">调度</span>
            </div>
            <div className="stat-card glass">
              <span className="stat-value">{overview.data.submissions ?? 0}</span>
              <span className="stat-label">待提交</span>
            </div>
          </div>
          <div className="zone">
            <h2 className="zone-title">用量摘要</h2>
            {usageRows.length === 0 ? (
              <p className="empty-note">暂无用量数据。</p>
            ) : (
              <table className="kv-table">
                <thead>
                  <tr>
                    <th>项目</th>
                    <th>数值</th>
                  </tr>
                </thead>
                <tbody>
                  {usageRows.map(([key, value]) => (
                    <tr key={key}>
                      <td>{key}</td>
                      <td>{String(value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </PageShell>
  )
}
