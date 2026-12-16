import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useApi } from '../hooks'
import type { SessionDetail, SessionsResponse } from '../api'

interface ProvidersResponse {
  enabled: boolean
  current: { provider: string; modelId: string }
  discovered: unknown[]
  notConfigured: unknown[]
}

interface ChatReply {
  sessionId: string
  status: string
  reply: string
}

interface Bubble {
  role: 'user' | 'assistant' | 'system'
  text: string
}

/**
 * 新会话:活对话(POST /api/chat → durable 会话回合) + 左侧历史会话回放。
 * 模型徽标随 /api/providers;faux 环境 mock 回复,接真模型即真实智能。
 */
export default function ChatPage() {
  const [selected, setSelected] = useState<number | null>(null)
  const [input, setInput] = useState('')
  const [bubbles, setBubbles] = useState<Bubble[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sessions = useApi<SessionsResponse>('/api/sessions')
  const detail = useApi<SessionDetail>(selected === null ? null : `/api/sessions/${selected}?tail=50`)
  const providers = useApi<ProvidersResponse>('/api/providers')
  const bottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [bubbles, sending])

  const send = async () => {
    const text = input.trim()
    if (!text || sending) return
    setInput('')
    setError(null)
    setBubbles((b) => [...b, { role: 'user', text }])
    setSending(true)
    try {
      const reply = await api.post<ChatReply>('/api/chat', { text })
      setBubbles((b) => [
        ...b,
        reply.status === 'done'
          ? { role: 'assistant', text: reply.reply || '(空回复)' }
          : { role: 'system', text: reply.reply },
      ])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  const modelBadge = providers.data
    ? `${providers.data.current.provider}/${providers.data.current.modelId}`
    : '…'

  return (
    <section className="page chat-page">
      <aside className="chat-sessions glass">
        <div className="chat-sessions-head">
          <span>最近会话</span>
          <button
            type="button"
            className="chat-refresh"
            onClick={() => {
              setSelected(null)
              sessions.reload()
            }}
            aria-label="新对话"
          >
            ✦ 新对话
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
          {selected !== null ? (
            detail.loading ? (
              <p className="chat-side-note">读取会话…</p>
            ) : detail.error ? (
              <p className="chat-side-note chat-side-err">{detail.error}</p>
            ) : (
              (detail.data?.entries ?? []).map((entry) => (
                <div key={entry.id} className={`chat-bubble chat-bubble-${entry.kind}`}>
                  <span className="chat-bubble-kind">{entry.kind}</span>
                  <span style={{ whiteSpace: 'pre-wrap' }}>{entry.text}</span>
                </div>
              ))
            )
          ) : (
            <>
              {bubbles.length === 0 && (
                <div className="chat-empty">
                  <div className="chat-empty-mark">✦</div>
                  <p className="chat-empty-title">开始新的对话</p>
                  <p className="chat-empty-hint">
                    直接输入发送;写操作会经审批闸门人工确认。当前模型:
                    <span className="cell-mono">{modelBadge}</span>
                    (faux = mock 回复,接真模型即真实智能)
                  </p>
                </div>
              )}
              {bubbles.map((b, i) => (
                <div key={i} className={`chat-bubble chat-bubble-${b.role === 'user' ? 'pi.user' : 'pi.assistant'}`}>
                  <span className="chat-bubble-kind">{b.role === 'user' ? '你' : b.role === 'system' ? '系统' : '助手'}</span>
                  <span style={{ whiteSpace: 'pre-wrap' }}>{b.text}</span>
                </div>
              ))}
              {sending && (
                <div className="chat-bubble chat-bubble-pi.assistant">
                  <span className="chat-bubble-kind">助手</span>
                  <span className="chat-side-note">正在思考…</span>
                </div>
              )}
              {error && <p className="empty-note empty-err">{error}</p>}
            </>
          )}
          <div ref={bottomRef} />
        </div>
        <div className="chat-composer">
          <textarea
            className="chat-input"
            value={selected !== null ? '' : input}
            disabled={selected !== null}
            placeholder={selected !== null ? '历史会话为回放;点左上「✦ 新对话」回到活对话。' : '输入消息…(Enter 发送,Shift+Enter 换行)'}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary chat-send"
            disabled={selected !== null || sending}
            onClick={() => void send()}
          >
            {sending ? '…' : '发送'}
          </button>
        </div>
      </div>
    </section>
  )
}
