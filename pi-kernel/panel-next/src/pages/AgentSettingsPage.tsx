import { useState } from 'react'
import { PageShell } from './PageShell'
import { api } from '../api'
import { useApi } from '../hooks'
import type { Persona, PersonaResponse } from '../api'

/**
 * 智能体设置：单页四区，顺序固定（A-06）。
 * 01 个性化 / 02 图片 / 03 扩展功能 / 04 运行时配置。
 * 个性化接底座 persona 只读投影与切换端点；其余分区未装配端点时按证据状态标注。
 */
export default function AgentSettingsPage() {
  const personas = useApi<PersonaResponse>('/api/persona')
  const [switching, setSwitching] = useState<string | null>(null)
  const [switchError, setSwitchError] = useState<string | null>(null)

  const selectPersona = async (persona: Persona) => {
    setSwitching(persona.id)
    setSwitchError(null)
    try {
      await api.put('/api/persona', { id: persona.id })
      personas.reload()
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : '人设切换失败')
    } finally {
      setSwitching(null)
    }
  }

  return (
    <PageShell title="智能体设置" description="个性化、图片、扩展功能与运行时配置。">
      <div className="zone">
        <h2 className="zone-title">01 · 个性化</h2>
        {personas.loading && <p className="empty-note">读取中…</p>}
        {personas.error && <p className="empty-note empty-err">{personas.error}</p>}
        {switchError && <p className="empty-note empty-err">{switchError}</p>}
        {personas.data && personas.data.enabled === false && (
          <p className="empty-note">人设模块未装配（当前运行时未启用该模块）。</p>
        )}
        {personas.data && personas.data.personas.length > 0 && (
          <div className="persona-list">
            {personas.data.personas.map((persona) => {
              const active = personas.data?.active === persona.id
              return (
                <button
                  type="button"
                  key={persona.id}
                  className={`persona-card glass${active ? ' active' : ''}`}
                  onClick={() => selectPersona(persona)}
                  disabled={switching !== null}
                >
                  <span className="persona-name">{persona.name ?? persona.id}</span>
                  {persona.description && <span className="persona-desc">{persona.description}</span>}
                  <span className={active ? 'tag tag-ok' : 'tag'}>{active ? '已应用' : switching === persona.id ? '切换中…' : '点击应用'}</span>
                </button>
              )
            })}
          </div>
        )}
        <p className="empty-note">运行中会话在下一轮对话生效，无需重启。自定义指令：当前运行时未提供对应端点，此状态仅为证据记录。</p>
      </div>
      <div className="zone">
        <h2 className="zone-title">02 · 图片</h2>
        <p className="empty-note">
          文生图与图生图的默认模型选择：当前运行时未提供对应端点，此状态仅为证据记录。
        </p>
      </div>
      <div className="zone">
        <h2 className="zone-title">03 · 扩展功能</h2>
        <p className="empty-note">三个即时保存开关：当前运行时未提供对应端点，此状态仅为证据记录。</p>
      </div>
      <div className="zone">
        <h2 className="zone-title">04 · 运行时配置</h2>
        <p className="empty-note">
          按配置目录动态呈现既有控件：当前运行时未提供对应端点，此状态仅为证据记录。
        </p>
      </div>
    </PageShell>
  )
}
