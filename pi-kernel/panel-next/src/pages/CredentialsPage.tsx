import { PageShell } from './PageShell'
import { useApi } from '../hooks'

interface CredentialsResponse {
  enabled: boolean
  credentials: Array<{ ref: string; kind: string; source: string; masked: string; note?: string; updatedAt: string }>
}

/** 凭据页:脱敏清单(零密文);登记/撤销由宿主服务面执行,模型与面板均只读。 */
export default function CredentialsPage() {
  const cred = useApi<CredentialsResponse>('/api/credentials')
  const rows = cred.data?.credentials ?? []

  return (
    <PageShell title="凭据" description="凭据登记(脱敏视图):env 记账默认不落盘,本地 vault 需显式 opt-in;全值仅宿主服务面可取,面板恒脱敏。">
      {cred.loading && <p className="empty-note">读取中…</p>}
      {cred.error && <p className="empty-note empty-err">{cred.error}</p>}
      {cred.data && cred.data.enabled === false && (
        <p className="empty-note">凭据模块未装配(当前运行时未启用)。</p>
      )}
      {cred.data && cred.data.enabled !== false && (
        <div className="zone">
          <h2 className="zone-title">登记清单({rows.length})</h2>
          {rows.length === 0 ? (
            <p className="empty-note">暂无凭据登记。</p>
          ) : (
            <table className="kv-table">
              <thead>
                <tr>
                  <th>ref</th>
                  <th>类型</th>
                  <th>来源</th>
                  <th>脱敏值</th>
                  <th>备注</th>
                  <th>更新时间</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.ref}>
                    <td className="cell-mono" title={row.ref}>{row.ref}</td>
                    <td>{row.kind}</td>
                    <td>
                      <span className={row.source === 'env' ? 'tag tag-ok' : 'tag tag-warn'}>{row.source}</span>
                    </td>
                    <td className="cell-mono">{row.masked}</td>
                    <td title={row.note}>{row.note ?? '—'}</td>
                    <td className="cell-mono">{row.updatedAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </PageShell>
  )
}
