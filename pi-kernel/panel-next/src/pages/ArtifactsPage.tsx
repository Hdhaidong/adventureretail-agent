import { useState } from 'react'
import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import { api } from '../api'

interface ArtifactsResponse {
  enabled: boolean
  artifacts: Array<{ id: string; name: string; kind: string; sha256: string; bytes: number; producedBy?: string; taskRef?: string; createdAt: string }>
}

interface ArtifactFull {
  enabled: boolean
  artifact?: { id: string; name: string; sha256: string; bytes: number; text?: string; truncated?: boolean }
}

/** 产物页:agent 产出物台账(sha256 完整性)+ 读回(超 8KB 截断标注);登记经模型/任务执行器,面板只读。 */
export default function ArtifactsPage() {
  const arts = useApi<ArtifactsResponse>('/api/artifacts')
  const [openId, setOpenId] = useState<string | null>(null)
  const [full, setFull] = useState<ArtifactFull['artifact'] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const rows = arts.data?.artifacts ?? []

  const open = async (id: string) => {
    setError(null)
    try {
      const res = await api.get<ArtifactFull>(`/api/artifacts/${encodeURIComponent(id)}`)
      setFull(res.artifact ?? null)
      setOpenId(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <PageShell title="产物" description="agent 产出物台账:落盘 + sha256 完整性;外部篡改可由校验发现;读回超 8KB 截断标注。">
      {arts.loading && <p className="empty-note">读取中…</p>}
      {arts.error && <p className="empty-note empty-err">{arts.error}</p>}
      {arts.data && arts.data.enabled === false && (
        <p className="empty-note">产物模块未装配(当前运行时未启用)。</p>
      )}
      {error && <p className="empty-note empty-err">{error}</p>}
      {arts.data && arts.data.enabled !== false && (
        <div className="zone">
          <h2 className="zone-title">产物台账({rows.length})</h2>
          {rows.length === 0 ? (
            <p className="empty-note">暂无产物。</p>
          ) : (
            <table className="kv-table">
              <thead>
                <tr>
                  <th>id</th>
                  <th>名称</th>
                  <th>类型</th>
                  <th>字节</th>
                  <th>sha256</th>
                  <th>产出方</th>
                  <th>时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-mono" title={row.id}>{row.id}</td>
                    <td title={row.name}>{row.name}</td>
                    <td>
                      <span className="tag">{row.kind}</span>
                    </td>
                    <td>{row.bytes}</td>
                    <td className="cell-mono" title={row.sha256}>{row.sha256.slice(0, 8)}</td>
                    <td>{row.producedBy ?? '—'}</td>
                    <td className="cell-mono">{row.createdAt}</td>
                    <td>
                      <button type="button" className="btn" onClick={() => open(row.id)}>
                        读回
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {openId && full && (
            <div className="skill-form">
              <h3 className="zone-title">
                {full.name}(sha:{full.sha256.slice(0, 8)}{full.truncated ? ' · 截断' : ''})
              </h3>
              <pre className="empty-note cell-mono" style={{ whiteSpace: 'pre-wrap' }}>{full.text ?? '(二进制产物,读 artifacts 目录原文)'}</pre>
              <button type="button" className="btn" onClick={() => { setOpenId(null); setFull(null) }}>
                收起
              </button>
            </div>
          )}
        </div>
      )}
    </PageShell>
  )
}
