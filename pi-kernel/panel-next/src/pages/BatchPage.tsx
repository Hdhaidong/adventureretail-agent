import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import type { ProgressResponse, TasksResponse } from '../api'

/** 批量任务：沿用既有任务列表与清单结构，不叠加团队协作规则（A-04）。 */
export default function BatchPage() {
  const tasks = useApi<TasksResponse>('/api/tasks')
  const progress = useApi<ProgressResponse>('/api/progress')

  return (
    <PageShell title="批量任务" description="任务队列与待办清单总览。">
      <div className="zone">
        <h2 className="zone-title">任务队列</h2>
        <div className="zone-actions">
          <button type="button" className="btn" onClick={tasks.reload}>
            刷新
          </button>
        </div>
        {tasks.loading && <p className="empty-note">读取中…</p>}
        {tasks.error && <p className="empty-note empty-err">{tasks.error}</p>}
        {tasks.data && tasks.data.queue.length === 0 && <p className="empty-note">队列为空。</p>}
        {tasks.data && tasks.data.queue.length > 0 && (
          <table className="kv-table">
            <thead>
              <tr>
                <th>标题</th>
                <th>状态</th>
                <th>来源</th>
                <th>下次执行</th>
              </tr>
            </thead>
            <tbody>
              {tasks.data.queue.map((task) => (
                <tr key={task.id}>
                  <td>{task.title}</td>
                  <td>{task.state}</td>
                  <td>{task.createdBy === 'agent' ? '智能体' : '控制台'}</td>
                  <td>{task.due ? new Date(task.due).toLocaleString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="zone">
        <h2 className="zone-title">待办清单</h2>
        {progress.loading && <p className="empty-note">读取中…</p>}
        {progress.error && <p className="empty-note empty-err">{progress.error}</p>}
        {progress.data && progress.data.enabled === false && (
          <p className="empty-note">任务清单未装配（当前运行时未启用该模块）。</p>
        )}
        {progress.data && (progress.data.todos ?? []).length === 0 && <p className="empty-note">暂无待办。</p>}
        {progress.data && (progress.data.todos ?? []).length > 0 && (
          <ul className="todo-list">
            {(progress.data.todos ?? []).map((todo, i) => (
              <li key={todo.id ?? i} className="todo-item">
                <span className={todo.status === 'completed' ? 'tag tag-ok' : 'tag'}>{todo.status ?? '—'}</span>
                <span>{todo.content ?? '—'}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  )
}
