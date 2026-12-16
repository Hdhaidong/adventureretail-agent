import { useState } from 'react'
import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import { api } from '../api'

interface ChannelsResponse {
  enabled: boolean
  channels: Array<{ id: string; brandName: string; status: string; configured: boolean; unread: number; inbound: number; outbound: number; lastAt: string | null }>
}

interface ChannelMessagesResponse {
  enabled: boolean
  messages: Array<{ id: string; direction: string; peer: string; text: string; at: number }>
}

interface ChannelsRealResponse {
  enabled: boolean
  channels: Array<{ channel: string; configured: boolean; hint: string }>
}

const CHANNEL_IDS = ['whatsapp', 'wecom', 'slack'] as const

/** 单渠道消息读回(选择后拉取) */
function ChannelMessages({ channel, reloadKey }: { channel: string; reloadKey: number }) {
  const messages = useApi<ChannelMessagesResponse>(`/api/channels/${encodeURIComponent(channel)}/messages?limit=20`)
  const rows = messages.data?.messages ?? []
  return (
    <div className="skill-form">
      <h4 className="zone-title">{channel} 消息（{rows.length}）</h4>
      {messages.loading && <p className="empty-note">读取中…</p>}
      {messages.data && rows.length === 0 && <p className="empty-note">暂无消息(下方「模拟入站」可发一条体验全链)。</p>}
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
                <td title={m.text}>{m.text.length > 80 ? `${m.text.slice(0, 80)}…` : m.text}</td>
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
 * 消息频道:网关渠道目录 + 每渠道消息读回 + 模拟入站(宿主/UI 演示通道) + 真实渠道供应商状态。
 * 外发红线:AI 外发一律经草稿闸门;此页的「模拟入站」为宿主/UI 演示入口(诚实标注)。
 */
export default function ChannelsPage() {
  const channels = useApi<ChannelsResponse>('/api/channels')
  const channelsReal = useApi<ChannelsRealResponse>('/api/channels-real')
  const [selected, setSelected] = useState<string>('whatsapp')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const rows = channels.data?.channels ?? []
  const realRows = channelsReal.data?.channels ?? []
  const selectedRow = rows.find((c) => c.id === selected)

  const refreshAll = () => {
    channels.reload()
    channelsReal.reload()
    setReloadKey((k) => k + 1)
  }

  const simulateInbound = async () => {
    const text = draft.trim()
    if (!text || busy) return
    setBusy(true)
    setNotice(null)
    try {
      await api.post(`/api/channels/${encodeURIComponent(selected)}/message`, { text, direction: 'in' })
      setNotice(`已模拟 ${selected} 入站一条(收件箱可见;真实渠道需配凭据走 webhook)`)
      setDraft('')
      refreshAll()
    } catch (err) {
      setNotice(`失败:${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageShell title="消息频道" description="网关渠道目录、每渠道消息读回与模拟入站;真实渠道接凭据后走 webhook 验签同链。">
      {channels.loading && <p className="empty-note">读取中…</p>}
      {channels.error && <p className="empty-note empty-err">{channels.error}</p>}
      {channels.data && channels.data.enabled === false && (
        <p className="empty-note">消息网关未装配。</p>
      )}
      {notice && <p className="empty-note">{notice}</p>}

      {channels.data && channels.data.enabled !== false && (
        <>
          <div className="zone">
            <h2 className="zone-title">渠道目录({rows.length})</h2>
            <table className="kv-table">
              <thead>
                <tr>
                  <th>渠道</th>
                  <th>品牌</th>
                  <th>状态</th>
                  <th>未读</th>
                  <th>入站</th>
                  <th>出站</th>
                  <th>最近</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((ch) => (
                  <tr key={ch.id}>
                    <td>{ch.id}</td>
                    <td>{ch.brandName ?? '—'}</td>
                    <td>
                      <span className={ch.configured ? 'tag tag-ok' : 'tag tag-warn'}>
                        {ch.configured ? '已配置' : 'mock'}
                      </span>
                    </td>
                    <td>{ch.unread}</td>
                    <td>{ch.inbound}</td>
                    <td>{ch.outbound}</td>
                    <td className="cell-mono">{ch.lastAt ? new Date(ch.lastAt).toISOString().slice(0, 19).replace('T', ' ') : '—'}</td>
                    <td>
                      <button
                        type="button"
                        className={`btn${selected === ch.id ? ' btn-primary' : ''}`}
                        onClick={() => setSelected(ch.id)}
                      >
                        查看消息
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="zone">
            <h2 className="zone-title">消息({selected})</h2>
            <ChannelMessages key={`${selected}:${reloadKey}`} channel={selected} reloadKey={reloadKey} />
            <h4 className="zone-title">模拟入站({selectedRow?.brandName ?? selected})</h4>
            <span className="row-actions">
              <input
                className="field"
                placeholder={`模拟一条 ${selected} 入站消息…`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void simulateInbound()
                }}
              />
              <button type="button" className="btn btn-primary" disabled={busy || !draft.trim()} onClick={() => void simulateInbound()}>
                模拟入站
              </button>
            </span>
          </div>

          <div className="zone">
            <h2 className="zone-title">真实渠道供应商({realRows.length})</h2>
            {channelsReal.loading && <p className="empty-note">读取中…</p>}
            {channelsReal.data && channelsReal.data.enabled === false && (
              <p className="empty-note">真实渠道适配器未装配(channels-native)。</p>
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
            <p className="empty-note">
              webhook 入站端点已就绪:POST /webhooks/slack · GET+POST /webhooks/whatsapp(密钥经 SLACK_SIGNING_SECRET / WHATSAPP_APP_SECRET / WHATSAPP_VERIFY_TOKEN)。
            </p>
          </div>
        </>
      )}
    </PageShell>
  )
}
