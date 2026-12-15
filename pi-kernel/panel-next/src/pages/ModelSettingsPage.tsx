import { PageShell } from './PageShell'
import { useApi } from '../hooks'
import type { CompactionResponse, OverviewResponse } from '../api'

/**
 * 模型设置：单页三区，顺序固定（A-05）。
 * 区一 预设服务商与模型目录 / 区二 本地服务商、自定义模型与传输 / 区三 本节不新增。
 * 当前运行时未提供模型目录与传输配置端点——按证据状态标注，不虚构控件。
 */
export default function ModelSettingsPage() {
  const overview = useApi<OverviewResponse>('/api/overview')
  const compaction = useApi<CompactionResponse>('/api/compaction?sessionId=default')
  const usageRows = overview.data?.usage?.summary ? Object.entries(overview.data.usage.summary) : []

  return (
    <PageShell title="模型设置" description="预设服务商与模型目录、本地模型与传输。">
      <div className="zone">
        <h2 className="zone-title">01 · 预设服务商与模型目录</h2>
        <p className="empty-note">
          模型目录与服务商配置端点：当前运行时未提供。密钥保存与启用以可用模型校验结果为门槛——校验未发生前不保存、不启用。
        </p>
        {overview.data && usageRows.length > 0 && (
          <table className="kv-table">
            <thead>
              <tr>
                <th>用量项目</th>
                <th>数值</th>
              </tr>
            </thead>
            <tbody>
              {usageRows.map(([key, value]) => (
                <tr key={key}>
                  <td>{key}</td>
                  <td>{String(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="zone">
        <h2 className="zone-title">02 · 本地服务商、自定义模型与传输</h2>
        <p className="empty-note">
          本地服务商与自定义模型字段：当前运行时未提供对应端点。模型传输方式保留 SSE、WebSocket 与自动选择，不新增第三套传输配置。
        </p>
        {compaction.data && (
          <table className="kv-table">
            <tbody>
              <tr>
                <th>压缩触发阈值</th>
                <td>{compaction.data.triggerTokens} tokens</td>
              </tr>
              <tr>
                <th>逐字保留预算</th>
                <td>{compaction.data.keepTokens} tokens</td>
              </tr>
              <tr>
                <th>压缩模块</th>
                <td>{compaction.data.enabled ? '已装配' : '未装配'}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
      <div className="zone">
        <h2 className="zone-title">03 · 本节不新增</h2>
        <p className="empty-note">
          账单、额度、多默认模型、故障切换、模型路由或新的业务级模型分配规则均不在本节范围内。
        </p>
      </div>
    </PageShell>
  )
}
