import { useState } from 'react'
import { api } from '../api'
import { useApi } from '../hooks'
import type { SessionDetail, SessionsResponse } from '../api'

/** 新会话：固定主入口。左侧最近会话，右侧只读回放；发送通道未装配时诚实提示。 */
export default function ChatPage() {
  const [selected, setSelected] = useState<number | null>(null)
  const [input, setInput] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const sessions = useApi<SessionsResponse>('/api/sessions')
  const detail = useApi<SessionDetail>(selected === null ? null : `/api/sessions/${selected}?tail=50`)

  const send = () => {
    const text = input.trim()
    if (!text) return
    setInput('')
    setNotice('发送通道未装配：当前运行时未提供控制台会话发送端点，外发内容一律经草稿闸门人工确认。')
  }

  return (
    <section className="page chat-page">
      <aside className="chat-sessions glass">
        <div className="chat-sessions-head">
          <span>最近会话</span>
          <button type="button" className="chat-refresh" onClick={sessions.reload} aria-label="刷新会话列表">
            刷新
          </button>
        </div>
        {sessions.loading && <p className="chat-side-note">读取中…</p>}
        {sessions.error && <p className="chat-side-note chat-side-err">{sessions.error}</p>}
        {sessions.data &&
          (sessions.data.sessions.length === 0 ? (
            <p className="chat-side-note">暂无历史会话</p>
          ) : (
            sessions.data.sessions.map((s) => (
              <button
                type="button"
                key={s.id}
                className={`chat-session-item${selected === s.id ? ' active' : ''}`}
                onClick={() => setSelected(s.id)}
              >
                <span className="chat-session-id">#{s.id}</span>
                <span className="chat-session-preview">{s.preview}</span>
              </button>
            ))
          ))}
      </aside>
      <div className="chat-main">
        <div className="chat-messages" aria-live="polite">
          {selected === null ? (
            <div className="chat-empty">
              <div className="chat-empty-mark">✦</div>
              <p className="chat-empty-title">开始新的对话</p>
              <p className="chat-empty-hint">从左侧选择历史会话回放，或输入内容。</p>
            </div>
          ) : detail.loading ? (
            <p className="chat-side-note">读取会话…</p>
          ) : detail.error ? (
            <p className="chat-side-note chat-side-err">{detail.error}</p>
          ) : (
            (detail.data?.entries ?? []).map((entry) => (
              <div key={entry.id} className={`chat-bubble chat-bubble-${entry.kind}`}>
                <span className="chat-bubble-kind">{entry.kind}</span>
                {entry.text}
              </div>
            ))
          )}
        </div>
        {notice && (
          <div className="chat-notice" role="status">
            {notice}
            <button type="button" className="chat-refresh" onClick={() => setNotice(null)}>
              知道了
            </button>
          </div>
        )}
        <div className="chat-composer">
          <textarea
            className="chat-input"
            value={input}
            placeholder="输入消息…"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
          />
          <button type="button" className="btn btn-primary chat-send" onClick={send}>
            发送
          </button>
        </div>
      </div>
    </section>
  )
}
