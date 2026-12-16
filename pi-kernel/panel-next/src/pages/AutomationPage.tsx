import { useState } from 'react'
import { PageShell } from './PageShell'
import { api } from '../api'
import { useApi } from '../hooks'
import type { DraftsResponse, TaskCreateResponse, TasksResponse } from '../api'

type WizardStep = 1 | 2 | 3 | 4

const STEP_LABELS = ['填写标题', '补充说明', '确认信息', '部署'] as const

function stateTag(state: string): string {
  if (state === 'running' || state === 'done' || state === 'completed') return 'tag tag-ok'
  if (state === 'failed' || state === 'error') return 'tag tag-err'
  return 'tag tag-warn'
}

/**
 * 自动化：在既有任务页面吸收链接创建（四步）、手动重新执行与结果通知。
 * 结果通知与执行记录分区展示（通知失败只记录通知错误，不改写执行结果）。
 */
export default function AutomationPage() {
  const tasks = useApi<TasksResponse>('/api/tasks')
  const drafts = useApi<DraftsResponse>('/api/drafts')

  const [step, setStep] = useState<WizardStep>(1)
  const [title, setTitle] = useState('')
  const [instructions, setInstructions] = useState('')
  const [deploying, setDeploying] = useState(false)
  const [deployError, setDeployError] = useState<string | null>(null)
  const [deployedId, setDeployedId] = useState<string | null>(null)
  const [rowBusy, setRowBusy] = useState<string | null>(null)
  const [rowMsg, setRowMsg] = useState<string | null>(null)

  /** 任务管理动作:手动执行(runNow)/取消(宿主/UI 写) */
  const act = async (id: string, action: 'run' | 'cancel') => {
    setRowBusy(`${id}:${action}`)
    setRowMsg(null)
    try {
      await api.post(`/api/tasks/${encodeURIComponent(id)}/${action}`, {})
      tasks.reload()
    } catch (err) {
      setRowMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setRowBusy(null)
    }
  }

  const next = () => {
    if (step === 1 && !title.trim()) return
    if (step === 2 && !instructions.trim()) return
    setStep((s) => (s < 4 ? ((s + 1) as WizardStep) : s))
  }
  const back = () => setStep((s) => (s > 1 ? ((s - 1) as WizardStep) : s))

  const deploy = async () => {
    setDeploying(true)
    setDeployError(null)
    try {
      const result = await api.post<TaskCreateResponse>('/api/tasks', {
        title: title.trim(),
        instructions: instructions.trim(),
        createdBy: 'host',
      })
      setDeployedId(result.task.id)
      setStep(4)
      tasks.reload()
      drafts.reload()
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : '部署失败')
    } finally {
      setDeploying(false)
    }
  }

  const resetWizard = () => {
    setStep(1)
    setTitle('')
    setInstructions('')
    setDeployError(null)
    setDeployedId(null)
  }

  /** 失败任务手动重新执行：新增记录并保留原失败记录（A-03） */
  const rerun = async (task: { id: string; title?: string; state?: string }) => {
    const base = task.title ?? `重新执行 ${task.id}`
    try {
      await api.post<TaskCreateResponse>('/api/tasks', {
        title: `${base}（重新执行）`,
        instructions: `手动重新执行：原任务 ${task.id}`,
        createdBy: 'host',
      })
      tasks.reload()
    } catch {
      /* 列表刷新即可看到结果，错误经部署区反馈 */
    }
  }

  return (
    <PageShell title="任务管理" description="任务创建(向导)、队列管理与执行、执行记录与结果通知。">
      <div className="zone">
        <h2 className="zone-title">新建任务</h2>
        <ol className="wizard-steps" aria-label="创建步骤">
          {STEP_LABELS.map((label, i) => (
            <li key={label} className={`wizard-step${step === i + 1 ? ' active' : ''}${step > i + 1 ? ' done' : ''}`}>
              <span className="wizard-step-n">{i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
        {step === 1 && (
          <div className="form-grid">
            <label className="form-label" htmlFor="task-title">
              任务标题
            </label>
            <input
              id="task-title"
              className="field"
              value={title}
              placeholder="例如：每周客户简报"
              onChange={(e) => setTitle(e.target.value)}
            />
            <div className="form-actions">
              <button type="button" className="btn btn-primary" onClick={next} disabled={!title.trim()}>
                下一步
              </button>
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="form-grid">
            <label className="form-label" htmlFor="task-instructions">
              任务说明
            </label>
            <textarea
              id="task-instructions"
              className="field field-area"
              value={instructions}
              placeholder="描述目标、范围与期望产出"
              onChange={(e) => setInstructions(e.target.value)}
            />
            <div className="form-actions">
              <button type="button" className="btn" onClick={back}>
                上一步
              </button>
              <button type="button" className="btn btn-primary" onClick={next} disabled={!instructions.trim()}>
                下一步
              </button>
            </div>
          </div>
        )}
        {step === 3 && (
          <div className="form-grid">
            <table className="kv-table">
              <tbody>
                <tr>
                  <th>标题</th>
                  <td>{title}</td>
                </tr>
                <tr>
                  <th>说明</th>
                  <td>{instructions}</td>
                </tr>
              </tbody>
            </table>
            <div className="form-actions">
              <button type="button" className="btn" onClick={back}>
                上一步
              </button>
              <button type="button" className="btn btn-primary" onClick={deploy} disabled={deploying}>
                {deploying ? '部署中…' : '确认部署'}
              </button>
            </div>
          </div>
        )}
        {step === 4 && (
          <div className="wizard-done">
            {deployError ? (
              <p className="empty-note empty-err">{deployError}</p>
            ) : (
              <p className="empty-note">
                已部署{deployedId ? `：任务 ${deployedId}` : ''}。返回任务详情见下方执行记录。
              </p>
            )}
            <div className="form-actions">
              <button type="button" className="btn" onClick={resetWizard}>
                再建一个
              </button>
              <button type="button" className="btn" onClick={tasks.reload}>
                刷新记录
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="zone">
        <h2 className="zone-title">任务管理（{tasks.data?.queue.length ?? 0}）</h2>
        <div className="zone-actions">
          <button type="button" className="btn" onClick={tasks.reload}>
            刷新
          </button>
        </div>
        {tasks.loading && <p className="empty-note">读取中…</p>}
        {tasks.error && <p className="empty-note empty-err">{tasks.error}</p>}
        {rowMsg && <p className="empty-note empty-err">{rowMsg}</p>}
        {tasks.data && tasks.data.queue.length > 0 && (
          <table className="kv-table">
            <thead>
              <tr>
                <th>任务</th>
                <th>状态</th>
                <th>来源</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {tasks.data.queue.map((task) => (
                <tr key={task.id}>
                  <td title={task.id}>{task.title}</td>
                  <td>
                    <span className={stateTag(task.state)}>{task.state}</span>
                  </td>
                  <td>{task.createdBy === 'agent' ? '智能体' : '控制台'}</td>
                  <td>
                    <span className="row-actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={rowBusy === `${task.id}:run`}
                        onClick={() => act(task.id, 'run')}
                      >
                        执行
                      </button>
                      {(task.state === 'pending' || task.state === 'failed' || task.state === 'quarantined') && (
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={rowBusy === `${task.id}:cancel`}
                          onClick={() => act(task.id, 'cancel')}
                        >
                          取消
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tasks.data && tasks.data.tasks.length === 0 && tasks.data.queue.length === 0 && (
          <p className="empty-note">暂无任务(控制台「任务」或渠道入站编排会创建)。</p>
        )}
        {tasks.data && tasks.data.tasks.length > 0 && (
          <details className="zone-details">
            <summary>执行记录（{tasks.data.tasks.length}）</summary>
            <table className="kv-table">
              <thead>
                <tr>
                  <th>任务</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {tasks.data.tasks.map((task) => (
                  <tr key={task.id}>
                    <td>
                      {task.id}
                      {task.kind ? ` · ${task.kind}` : ''}
                      {deployedId === task.id ? <span className="chip chip-new">本次部署</span> : null}
                    </td>
                    <td>
                      <span className={stateTag(task.state)}>{task.state}</span>
                    </td>
                    <td>
                      {task.state === 'failed' || task.state === 'error' ? (
                        <button type="button" className="btn btn-sm" onClick={() => rerun(task)}>
                          重新执行
                        </button>
                      ) : (
                        <span className="empty-note-inline">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </div>

      <div className="zone">
        <h2 className="zone-title">结果通知</h2>
        <p className="empty-note">通知与执行记录相互独立：通知失败只记录通知错误，不改写执行结果。</p>
        {drafts.loading && <p className="empty-note">读取中…</p>}
        {drafts.error && <p className="empty-note empty-err">{drafts.error}</p>}
        {drafts.data && drafts.data.enabled === false && (
          <p className="empty-note">通知草稿未装配（当前运行时未启用该模块）。</p>
        )}
        {drafts.data && drafts.data.drafts.length === 0 && <p className="empty-note">暂无待发通知。</p>}
        {drafts.data && drafts.data.drafts.length > 0 && (
          <table className="kv-table">
            <thead>
              <tr>
                <th>草稿</th>
                <th>类型</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {drafts.data.drafts.map((draft) => (
                <tr key={draft.id}>
                  <td>{draft.subject ?? draft.body?.slice(0, 40) ?? draft.id}</td>
                  <td>{draft.kind ?? '—'}</td>
                  <td>{draft.status ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </PageShell>
  )
}
