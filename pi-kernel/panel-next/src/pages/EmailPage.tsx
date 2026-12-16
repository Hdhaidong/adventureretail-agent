import { useState } from 'react'
import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import { api } from '../api'
import type { ChannelsResponse, DraftsResponse, TemplatesResponse } from '../api'

interface ChannelsRealResponse {
  enabled: boolean
  channels: Array<{ channel: string; configured: boolean; hint: string }>
}

interface ChannelMessagesResponse {
  enabled: boolean
  messages: Array<{ id: string; direction: string; peer: string; text: string; at: number }>
}

/** 单渠道最近消息(只读;展开时拉取) */
function ChannelMessages({ channel }: { channel: string }) {
  const messages = useApi<ChannelMessagesResponse>(`/api/channels/${encodeURIComponent(channel)}/messages?limit=10`)
  const rows = messages.data?.messages ?? []
  return (
    <div className="skill-form">
      <h4 className="zone-title">{channel}（{rows.length}）</h4>
      {messages.loading && <p className="empty-note">读取中…</p>}
      {messages.data && rows.length === 0 && <p className="empty-note">暂无消息。</p>}
      {rows.length > 0 && (
        <table className="kv-table">
          <thead>
            <tr>
              <th>方向</th>
              <th>对端</th>
              <th>内容</th>
              <th>时间</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td>
                  <span className={m.direction === 'in' ? 'tag tag-warn' : 'tag tag-ok'}>
                    {m.direction === 'in' ? '入站' : '出站'}
                  </span>
                </td>
                <td className="cell-mono">{m.peer}</td>
                <td title={m.text}>{m.text.length > 60 ? `${m.text.slice(0, 60)}…` : m.text}</td>
                <td className="cell-mono">{new Date(m.at * 1000).toISOString().slice(0, 19).replace('T', ' ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

/**
 * 邮件页：草稿审批、模板库与收发渠道。
 * 对标 OpenWorker mailer：模型起草 → 人工审改 → 确认投递（外发一律经草稿闸门）。
 */
export default function EmailPage() {
  const drafts = useApi<DraftsResponse>('/api/drafts')
  const templates = useApi<TemplatesResponse>('/api/drafts/templates')
  const channels = useApi<ChannelsResponse>('/api/channels')
  const channelsReal = useApi<ChannelsRealResponse>('/api/channels-real')

  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState({ to: '', subject: '', body: '' })
  const [busy, setBusy] = useState(false)
  const [rowBusy, setRowBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const rows = drafts.data?.drafts ?? []
  const tplRows = templates.data?.templates ?? []
  const channelRows = channels.data?.channels ?? []
  const realRows = channelsReal.data?.channels ?? []

  const refresh = () => {
    drafts.reload()
    templates.reload()
    channels.reload()
    channelsReal.reload()
  }

  const act = async (id: string, action: 'approve' | 'reject' | 'deliver') => {
    setRowBusy(`${id}:${action}`)
    setMessage(null)
    setError(null)
    try {
      await api.post(`/api/drafts/${encodeURIComponent(id)}/${action}`, {})
      setMessage(`草稿 ${id} 已${action === 'approve' ? '批准' : action === 'reject' ? '驳回' : '投递'}`)
      refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setRowBusy(null)
    }
  }

  const startEdit = (id: string, to?: string, subject?: string, body?: string) => {
    setEditing(id)
    setForm({ to: to ?? '', subject: subject ?? '', body: body ?? '' })
    setMessage(null)
    setError(null)
  }

  const saveEdit = async (id: string) => {
    setBusy(true)
    setError(null)
    try {
      await api.post(`/api/drafts/${encodeURIComponent(id)}/edit`, form)
      setMessage(`草稿 ${id} 已修改（仍需人工批准后投递）`)
      setEditing(null)
      refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageShell title="邮件" description="草稿审批、模板库与收发渠道（外发一律经人工确认）。">
      {drafts.loading && <p className="empty-note">读取中…</p>}
      {drafts.error && <p className="empty-note empty-err">{drafts.error}</p>}
      {drafts.data && drafts.data.enabled === false && (
        <p className="empty-note">草稿闸门未装配（当前运行时未启用外发通道）。</p>
      )}
      {message && <p className="empty-note">{message}</p>}
      {error && <p className="empty-note empty-err">{error}</p>}

      {drafts.data && drafts.data.enabled !== false && (
        <>
          <div className="zone">
            <h2 className="zone-title">草稿审批（{rows.length}）</h2>
            {rows.length === 0 ? (
              <p className="empty-note">暂无待审草稿。模型起草的外发内容会先落在这里。</p>
            ) : (
              <table className="kv-table">
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>类型</th>
                    <th>渠道</th>
                    <th>收件人</th>
                    <th>主题</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="cell-mono">{row.createdAt ?? '—'}</td>
                      <td>{row.kind ?? '—'}</td>
                      <td>{row.channel ?? '—'}</td>
                      <td className="cell-mono" title={row.to}>{row.to ?? '—'}</td>
                      <td title={row.subject}>{row.subject ?? '—'}</td>
                      <td>
                        <span className="tag tag-warn">{row.status ?? 'pending'}</span>
                      </td>
                      <td>
                        <span className="row-actions">
                          <button
                            type="button"
                            className="btn"
                            disabled={rowBusy === `${row.id}:approve`}
                            onClick={() => act(row.id, 'approve')}
                          >
                            批准
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={rowBusy === `${row.id}:reject`}
                            onClick={() => act(row.id, 'reject')}
                          >
                            驳回
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={rowBusy === `${row.id}:deliver`}
                            onClick={() => act(row.id, 'deliver')}
                          >
                            投递
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={editing === row.id}
                            onClick={() => startEdit(row.id, row.to, row.subject, row.body)}
                          >
                            编辑
                          </button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {editing && (
              <div className="skill-form">
                <input
                  className="field"
                  placeholder="收件人（to）"
                  value={form.to}
                  onChange={(e) => setForm((f) => ({ ...f, to: e.target.value }))}
                />
                <input
                  className="field"
                  placeholder="主题（subject）"
                  value={form.subject}
                  onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                />
                <textarea
                  className="field"
                  rows={4}
                  placeholder="正文（body）"
                  value={form.body}
                  onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
                />
                <span className="row-actions">
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => saveEdit(editing)}>
                    保存修改
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => setEditing(null)}>
                    取消
                  </button>
                </span>
              </div>
            )}
          </div>

          <div className="zone">
            <h2 className="zone-title">模板库（{tplRows.length}）</h2>
            {templates.loading && <p className="empty-note">读取中…</p>}
            {templates.data && tplRows.length === 0 && <p className="empty-note">暂无模板使用记录。</p>}
            {tplRows.length > 0 && (
              <table className="kv-table">
                <thead>
                  <tr>
                    <th>类型</th>
                    <th>模板</th>
                    <th>使用</th>
                    <th>变量</th>
                  </tr>
                </thead>
                <tbody>
                  {tplRows.map((tpl) => (
                    <tr key={`${tpl.kind}:${tpl.templateId}`}>
                      <td>{tpl.kind}</td>
                      <td className="cell-mono" title={tpl.sample?.body}>{tpl.templateId}</td>
                      <td>{tpl.uses}</td>
                      <td>
                        <span className="chip-wrap">
                          {tpl.variables.map((v) => (
                            <span key={v} className="chip">{v}</span>
                          ))}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="zone">
            <h2 className="zone-title">收发渠道（{channelRows.length}）</h2>
            {channels.loading && <p className="empty-note">读取中…</p>}
            {channels.data && channels.data.enabled === false && (
              <p className="empty-note">消息网关未装配（渠道统计不可用）。</p>
            )}
            {channelRows.length === 0 && channels.data?.enabled !== false && (
              <p className="empty-note">暂无渠道。</p>
            )}
            {channelRows.length > 0 && (
              <table className="kv-table">
                <thead>
                  <tr>
                    <th>渠道</th>
                    <th>品牌</th>
                    <th>状态</th>
                    <th>未读</th>
                    <th>入站</th>
                    <th>出站</th>
                  </tr>
                </thead>
                <tbody>
                  {channelRows.map((ch) => (
                    <tr key={ch.id}>
                      <td>{ch.id}</td>
                      <td>{ch.brandName ?? '—'}</td>
                      <td>
                        <span className={ch.configured ? 'tag tag-ok' : 'tag tag-warn'}>
                          {ch.configured ? '已配置' : '未配置'}
                        </span>
                      </td>
                      <td>{ch.unread}</td>
                      <td>{ch.inbound}</td>
                      <td>{ch.outbound}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="zone">
            <h2 className="zone-title">真实渠道供应商（{realRows.length}）</h2>
            {channelsReal.loading && <p className="empty-note">读取中…</p>}
            {channelsReal.data && channelsReal.data.enabled === false && (
              <p className="empty-note">真实渠道适配器未装配（channels-native）。</p>
            )}
            {realRows.length > 0 && (
              <table className="kv-table">
                <thead>
                  <tr>
                    <th>渠道</th>
                    <th>配置状态</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {realRows.map((ch) => (
                    <tr key={ch.channel}>
                      <td>{ch.channel}</td>
                      <td>
                        <span className={ch.configured ? 'tag tag-ok' : 'tag tag-warn'}>
                          {ch.configured ? '已配置' : '未配置'}
                        </span>
                      </td>
                      <td title={ch.hint}>{ch.hint}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <details className="zone-details">
              <summary>最近消息（每渠道近 10 条）</summary>
              {['whatsapp', 'wecom', 'slack'].map((channel) => (
                <ChannelMessages key={channel} channel={channel} />
              ))}
            </details>
          </div>
        </>
      )}
    </PageShell>
  )
}
