import { useState } from 'react'
import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import { api } from '../api'

interface DocumentsResponse {
  enabled: boolean
  documents: Array<{ id: string; title: string; tags: string[]; rev: number; bytes: number; createdAt: string; updatedAt: string }>
}

interface DocumentFull {
  enabled: boolean
  document?: { id: string; title: string; tags: string[]; content: string; rev: number; updatedAt: string; history: Array<{ rev: number; at: string; content: string }> }
}

/** 文档页:命名文档清单 + 全文读回(修订历史近 10 版);写能力在模型/服务面,面板只读。 */
export default function DocumentsPage() {
  const docs = useApi<DocumentsResponse>('/api/documents')
  const [openId, setOpenId] = useState<string | null>(null)
  const [full, setFull] = useState<DocumentFull['document'] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const rows = docs.data?.documents ?? []

  const open = async (id: string) => {
    setError(null)
    try {
      const res = await api.get<DocumentFull>(`/api/documents/${encodeURIComponent(id)}`)
      setFull(res.document ?? null)
      setOpenId(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <PageShell title="文档" description="命名文档 + 修订历史(近 10 版) + 标题/正文/标签检索;创建与更新经模型工具或服务面。">
      {docs.loading && <p className="empty-note">读取中…</p>}
      {docs.error && <p className="empty-note empty-err">{docs.error}</p>}
      {docs.data && docs.data.enabled === false && (
        <p className="empty-note">文档模块未装配(当前运行时未启用)。</p>
      )}
      {error && <p className="empty-note empty-err">{error}</p>}
      {docs.data && docs.data.enabled !== false && (
        <div className="zone">
          <h2 className="zone-title">文档清单({rows.length})</h2>
          {rows.length === 0 ? (
            <p className="empty-note">暂无文档。</p>
          ) : (
            <table className="kv-table">
              <thead>
                <tr>
                  <th>id</th>
                  <th>标题</th>
                  <th>版本</th>
                  <th>字节</th>
                  <th>标签</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="cell-mono" title={row.id}>{row.id}</td>
                    <td title={row.title}>{row.title}</td>
                    <td>
                      <span className="tag">rev{row.rev}</span>
                    </td>
                    <td>{row.bytes}</td>
                    <td>
                      <span className="chip-wrap">
                        {row.tags.map((t) => (
                          <span key={t} className="chip">{t}</span>
                        ))}
                      </span>
                    </td>
                    <td className="cell-mono">{row.updatedAt}</td>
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
                {full.title}(rev{full.rev})
              </h3>
              <pre className="empty-note cell-mono" style={{ whiteSpace: 'pre-wrap' }}>{full.content}</pre>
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
