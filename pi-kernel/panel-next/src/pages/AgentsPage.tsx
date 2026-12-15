import { useState } from 'react'
import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import { api } from '../api'
import type { PersonaResponse } from '../api'

/**
 * 智能体页：Persona 数字员工卡片（OpenWorker manifest 范式）。
 * 只读投影 + 宿主/UI 切换 active —— 模型只读 persona_list，不经此端点。
 */
export default function AgentsPage() {
  const personas = useApi<PersonaResponse>('/api/persona')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const list = personas.data?.personas ?? []
  const active = personas.data?.active ?? null

  const select = async (id: string) => {
    if (id === active) return
    setBusyId(id)
    setError(null)
    try {
      await api.put('/api/persona', { id })
      personas.reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <PageShell title="智能体" description="Persona 数字员工：切换当前角色与规则（OpenWorker manifest 范式；切换为宿主/UI 操作）。">
      {personas.loading && <p className="empty-note">读取中…</p>}
      {personas.error && <p className="empty-note empty-err">{personas.error}</p>}
      {personas.data && personas.data.enabled === false && (
        <p className="empty-note">Persona 目录未装配（当前运行时未启用该模块）。</p>
      )}
      {personas.data && personas.data.enabled !== false && (
        <div className="zone">
          <h2 className="zone-title">
            数字员工
            {active && (
              <span className="zone-title-meta">
                当前：<strong>{list.find((p) => p.id === active)?.name ?? active}</strong>
              </span>
            )}
          </h2>
          {error && <p className="empty-note empty-err">{error}</p>}
          {list.length === 0 ? (
            <p className="empty-note">暂无已登记 Persona。</p>
          ) : (
            <div className="persona-grid">
              {list.map((persona) => {
                const isActive = persona.id === active
                return (
                  <button
                    key={persona.id}
                    type="button"
                    className={`persona-card ${isActive ? 'is-active' : ''}`}
                    onClick={() => select(persona.id)}
                    disabled={busyId === persona.id}
                    aria-pressed={isActive}
                  >
                    <header className="persona-card-head">
                      <span className="persona-avatar" aria-hidden>
                        {(persona.name ?? persona.id).slice(0, 1).toUpperCase()}
                      </span>
                      <span className="persona-card-name">{persona.name ?? persona.id}</span>
                      <span className={`persona-state ${isActive ? 'is-on' : ''}`}>{isActive ? '执勤中' : '待命'}</span>
                    </header>
                    {persona.description && <p className="persona-card-desc">{persona.description}</p>}
                    <footer className="persona-card-meta">
                      <span className="skill-meta-item">{persona.rules.length} 条规则</span>
                      <span className="skill-meta-item">{persona.id}</span>
                    </footer>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </PageShell>
  )
}
