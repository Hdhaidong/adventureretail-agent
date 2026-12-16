import { useState } from 'react'
import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import type { KnowledgeResponse } from '../api'

/** 知识库：包目录、条目浏览与检索（只读投影；导入与整理开关未装配时诚实标注）。 */
export default function KnowledgePage() {
  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [packId, setPackId] = useState<string | undefined>(undefined)
  const params = new URLSearchParams()
  if (submitted) params.set('query', submitted)
  if (packId) params.set('packId', packId)
  const knowledge = useApi<KnowledgeResponse>(`/api/knowledge${params.size > 0 ? `?${params}` : ''}`)

  const search = () => setSubmitted(query.trim())

  return (
    <PageShell title="知识库" description="知识包目录、资料条目与检索。">
      <div className="zone">
        <h2 className="zone-title">检索</h2>
        <div className="search-row">
          <input
            className="field"
            value={query}
            placeholder="输入关键词检索知识条目…"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') search()
            }}
          />
          <button type="button" className="btn btn-primary" onClick={search}>
            检索
          </button>
        </div>
        {knowledge.data && knowledge.data.enabled === false && (
          <p className="empty-note">知识库未装配（当前运行时未启用该模块）。</p>
        )}
        {submitted && knowledge.data?.hits && (
          <div className="zone">
            <h3 className="zone-subtitle">命中（{knowledge.data.hits.length}）</h3>
            {knowledge.data.hits.length === 0 ? (
              <p className="empty-note">无命中条目。</p>
            ) : (
              <ul className="hit-list">
                {knowledge.data.hits.map((hit) => (
                  <li key={`${hit.packId}/${hit.id}`} className="hit-item glass">
                    <span className="hit-title">{hit.title}</span>
                    <span className="hit-pack">{hit.packId}</span>
                    <p className="hit-snippet">{hit.snippet}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {knowledge.data && knowledge.data.enabled !== false && (
        <>
          <div className="zone">
            <h2 className="zone-title">知识包</h2>
            {knowledge.data.packs.length === 0 ? (
              <p className="empty-note">暂无知识包。</p>
            ) : (
              <div className="chip-wrap">
                {knowledge.data.packs.map((pack) => (
                  <button
                    type="button"
                    key={pack.id}
                    className={`chip chip-btn${packId === pack.id ? ' active' : ''}`}
                    onClick={() => setPackId(packId === pack.id ? undefined : pack.id)}
                  >
                    {pack.name ?? pack.id} · {pack.entries} 条
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="zone">
            <h2 className="zone-title">条目{packId ? `（${packId}）` : ''}</h2>
            {(knowledge.data.entries ?? []).length === 0 ? (
              <p className="empty-note">暂无条目。</p>
            ) : (
              <table className="kv-table">
                <thead>
                  <tr>
                    <th>标题</th>
                    <th>所属包</th>
                    <th>更新时间</th>
                  </tr>
                </thead>
                <tbody>
                  {(knowledge.data.entries ?? []).map((entry) => (
                    <tr key={`${entry.packId}/${entry.id}`}>
                      <td>{entry.title ?? entry.id}</td>
                      <td>{entry.packId}</td>
                      <td>{entry.updatedAt ? new Date(entry.updatedAt).toLocaleString() : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="empty-note">资料导入与整理设置：当前运行时未提供对应端点，此状态仅为证据记录。</p>
          </div>
        </>
      )}
    </PageShell>
  )
}
