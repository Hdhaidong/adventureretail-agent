import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import type { DataSourcesResponse, InsightsResponse } from '../api'

function severityTag(severity: string): string {
  if (severity === 'critical') return 'tag tag-err'
  if (severity === 'warn') return 'tag tag-warn'
  return 'tag tag-ok'
}

/** 场景：可浏览、可查看的既有定位，不扩展为流程搭建平台（A-04）。 */
export default function ScenesPage() {
  const insights = useApi<InsightsResponse>('/api/insights')
  const sources = useApi<DataSourcesResponse>('/api/data/sources')

  return (
    <PageShell title="场景" description="业务信号、洞察与数据源目录。">
      <div className="zone">
        <h2 className="zone-title">业务洞察</h2>
        {insights.loading && <p className="empty-note">读取中…</p>}
        {insights.error && <p className="empty-note empty-err">{insights.error}</p>}
        {insights.data && insights.data.enabled === false && (
          <p className="empty-note">洞察未装配（当前运行时未启用该模块）。</p>
        )}
        {insights.data && insights.data.insights.length === 0 && <p className="empty-note">暂无洞察记录。</p>}
        {insights.data && insights.data.insights.length > 0 && (
          <table className="kv-table">
            <thead>
              <tr>
                <th>标题</th>
                <th>级别</th>
                <th>对象</th>
                <th>指标</th>
              </tr>
            </thead>
            <tbody>
              {insights.data.insights.map((insight) => (
                <tr key={insight.id}>
                  <td>{insight.title}</td>
                  <td>
                    <span className={severityTag(insight.severity)}>{insight.severity}</span>
                  </td>
                  <td>{insight.entity}</td>
                  <td>{insight.metric}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="zone">
        <h2 className="zone-title">数据源</h2>
        {sources.loading && <p className="empty-note">读取中…</p>}
        {sources.error && <p className="empty-note empty-err">{sources.error}</p>}
        {sources.data && sources.data.enabled === false && (
          <p className="empty-note">数据源目录未装配（当前运行时未启用该模块）。</p>
        )}
        {sources.data && sources.data.sources.length === 0 && <p className="empty-note">暂无数据源。</p>}
        {sources.data && sources.data.sources.length > 0 && (
          <table className="kv-table">
            <thead>
              <tr>
                <th>数据包</th>
                <th>版本</th>
                <th>文件数</th>
              </tr>
            </thead>
            <tbody>
              {sources.data.sources.map((source) => (
                <tr key={source.pack}>
                  <td>{source.pack}</td>
                  <td>{source.version ?? '—'}</td>
                  <td>{source.files ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </PageShell>
  )
}
