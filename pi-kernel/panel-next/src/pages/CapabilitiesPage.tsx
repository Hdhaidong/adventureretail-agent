import { useState } from 'react'
import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import { api } from '../api'
import type { OverviewResponse, SkillsResponse, SkillManifest } from '../api'

/** 表单提交状态 */
interface ActionState {
  busy: boolean
  message: string | null
  error: boolean
}

const IDLE: ActionState = { busy: false, message: null, error: false }

/** 能力页：Skill 卡片网格（skills-manifest 对齐星轨）+ 三件套（创建/安装/发布）+ 调用指标 */
export default function CapabilitiesPage() {
  const skills = useApi<SkillsResponse>('/api/skills')
  const overview = useApi<OverviewResponse>('/api/overview')
  const metrics = useApi<Record<string, number>>('/api/metrics')

  const [toggleBusy, setToggleBusy] = useState<string | null>(null)
  const [toggleError, setToggleError] = useState<string | null>(null)
  const metricRows = metrics.data ? Object.entries(metrics.data) : []

  const list = skills.data?.skills ?? []
  const enabledCount = list.filter((s) => s.enabled !== false).length

  const toggleSkill = async (skill: SkillManifest) => {
    setToggleBusy(skill.name)
    setToggleError(null)
    try {
      await api.put(`/api/skills/${encodeURIComponent(skill.name)}`, { enabled: skill.enabled === false })
      skills.reload()
    } catch (err) {
      setToggleError(err instanceof Error ? err.message : String(err))
    } finally {
      setToggleBusy(null)
    }
  }

  return (
    <PageShell title="能力" description="Skill 安装、启停、创建与发布（skills-manifest 对齐星轨；写操作仅宿主/UI）。">
      <div className="zone">
        <h2 className="zone-title">能力清单</h2>
        {skills.loading && <p className="empty-note">读取中…</p>}
        {skills.error && <p className="empty-note empty-err">{skills.error}</p>}
        {skills.data && skills.data.enabled === false && (
          <p className="empty-note">Skill 目录未装配（当前运行时未启用该模块）。</p>
        )}
        {skills.data && skills.data.enabled !== false && (
          <>
            <div className="stat-row">
              <div className="stat-card glass">
                <span className="stat-value">{list.length}</span>
                <span className="stat-label">Skill</span>
              </div>
              <div className="stat-card glass">
                <span className="stat-value">{enabledCount}</span>
                <span className="stat-label">已启用</span>
              </div>
              <div className="stat-card glass">
                <span className="stat-value">{overview.data?.tools?.length ?? 0}</span>
                <span className="stat-label">已装配工具</span>
              </div>
            </div>
            {toggleError && <p className="empty-note empty-err">{toggleError}</p>}
            {list.length === 0 ? (
              <p className="empty-note">暂无已安装 Skill。可从下方「安装能力」导入，或「创建能力」新建。</p>
            ) : (
              <div className="skill-grid">
                {list.map((skill) => (
                  <article key={skill.name} className={`skill-card ${skill.enabled === false ? 'is-off' : ''}`}>
                    <header className="skill-card-head">
                      <span className="skill-card-name" title={skill.name}>{skill.alias || skill.name}</span>
                      <span className={`skill-state ${skill.enabled === false ? 'is-off' : 'is-on'}`}>
                        {skill.enabled === false ? '已停用' : '启用中'}
                      </span>
                    </header>
                    {skill.description && <p className="skill-card-desc">{skill.description}</p>}
                    <footer className="skill-card-meta">
                      {skill.version && <span className="skill-meta-item">v{skill.version}</span>}
                      {skill.source && <span className="skill-meta-item">{skill.source}</span>}
                      {skill.type && <span className="tag">{skill.type}</span>}
                      {skill.requiresCloud && <span className="tag tag-warn">需云端</span>}
                      <button
                        type="button"
                        className="btn skill-toggle"
                        disabled={toggleBusy === skill.name}
                        onClick={() => toggleSkill(skill)}
                      >
                        {toggleBusy === skill.name ? '…' : skill.enabled === false ? '启用' : '停用'}
                      </button>
                    </footer>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <SkillActions reload={skills.reload} />

      <div className="zone">
        <h2 className="zone-title">调用指标</h2>
        {metrics.loading && <p className="empty-note">读取中…</p>}
        {metrics.error && <p className="empty-note empty-err">{metrics.error}</p>}
        {metrics.data && metricRows.length === 0 && <p className="empty-note">暂无指标数据。</p>}
        {metricRows.length > 0 && (
          <table className="kv-table">
            <thead>
              <tr>
                <th>指标</th>
                <th>数值</th>
              </tr>
            </thead>
            <tbody>
              {metricRows.map(([key, value]) => (
                <tr key={key}>
                  <td>{key}</td>
                  <td>{String(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </PageShell>
  )
}

/** 三件套操作区：create-skill / install-ability / publish-ability（宿主/UI 写入口） */
function SkillActions({ reload }: { reload: () => void }) {
  const [create, setCreate] = useState<ActionState>(IDLE)
  const [install, setInstall] = useState<ActionState>(IDLE)
  const [publish, setPublish] = useState<ActionState>(IDLE)

  const [createForm, setCreateForm] = useState({ name: '', description: '', type: 'skill' })
  const [installSource, setInstallSource] = useState('')
  const [publishName, setPublishName] = useState('')

  const run = async (
    setter: React.Dispatch<React.SetStateAction<ActionState>>,
    path: string,
    body: unknown,
    okText: string,
    reset?: () => void,
  ) => {
    setter({ busy: true, message: null, error: false })
    try {
      await api.post(path, body)
      setter({ busy: false, message: okText, error: false })
      reload()
      reset?.()
    } catch (err) {
      setter({ busy: false, message: err instanceof Error ? err.message : String(err), error: true })
    }
  }

  return (
    <div className="zone">
      <h2 className="zone-title">能力三件套</h2>
      <p className="empty-note-inline">对齐星轨原版 skill 数据链路：创建 → 安装 → 发布。写操作仅宿主/UI，AI 不经此。</p>

      <details className="zone-details">
        <summary>创建能力（create-skill）</summary>
        <div className="skill-form">
          <input
            className="field"
            placeholder="name（如 wenmai-1688-reviews）"
            value={createForm.name}
            onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
          />
          <input
            className="field"
            placeholder="描述（一句话用途）"
            value={createForm.description}
            onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
          />
          <select
            className="field"
            value={createForm.type}
            onChange={(e) => setCreateForm((f) => ({ ...f, type: e.target.value }))}
          >
            <option value="skill">skill</option>
            <option value="plugin">plugin</option>
          </select>
          <button
            type="button"
            className="btn btn-primary"
            disabled={create.busy || !createForm.name.trim()}
            onClick={() =>
              run(
                setCreate,
                '/api/skills/create',
                createForm,
                `已创建 ${createForm.name}`,
                () => setCreateForm({ name: '', description: '', type: 'skill' }),
              )
            }
          >
            创建
          </button>
        </div>
        {create.message && <p className={`empty-note ${create.error ? 'empty-err' : ''}`}>{create.message}</p>}
      </details>

      <details className="zone-details">
        <summary>安装能力（install-ability）</summary>
        <div className="skill-form">
          <input
            className="field"
            placeholder="来源（manifest 路径或目录，如 ./skills/my-skill）"
            value={installSource}
            onChange={(e) => setInstallSource(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={install.busy || !installSource.trim()}
            onClick={() =>
              run(
                setInstall,
                '/api/skills/install',
                { source: installSource },
                `已安装 ${installSource}`,
                () => setInstallSource(''),
              )
            }
          >
            安装
          </button>
        </div>
        {install.message && <p className={`empty-note ${install.error ? 'empty-err' : ''}`}>{install.message}</p>}
      </details>

      <details className="zone-details">
        <summary>发布能力（publish-ability）</summary>
        <div className="skill-form">
          <input
            className="field"
            placeholder="要发布的 Skill name"
            value={publishName}
            onChange={(e) => setPublishName(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={publish.busy || !publishName.trim()}
            onClick={() =>
              run(
                setPublish,
                '/api/skills/publish',
                { name: publishName },
                `已发布 ${publishName}`,
                () => setPublishName(''),
              )
            }
          >
            发布
          </button>
        </div>
        {publish.message && <p className={`empty-note ${publish.error ? 'empty-err' : ''}`}>{publish.message}</p>}
      </details>
    </div>
  )
}
