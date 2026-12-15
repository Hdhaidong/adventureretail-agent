import { useEffect, useState } from 'react'
import { PageShell } from './PageShell'
import {
  ACCENTS,
  applyAppearance,
  readAppearance,
  saveAppearance,
  type AccentId,
} from '../appearance'

export default function AppearancePage() {
  const [accent, setAccent] = useState<AccentId>(() => readAppearance().accent)
  const [decor, setDecor] = useState<boolean>(() => readAppearance().decor)

  useEffect(() => {
    applyAppearance({ accent, decor })
    saveAppearance({ accent, decor })
  }, [accent, decor])

  return (
    <PageShell title="外观" description="语言、模式、主题、装饰、侧栏与指针">
      <div className="zone">
        <h2 className="zone-title">01 · 主题色</h2>
        <p className="empty-note">即时生效：仅影响控制台界面呈现，保存于本地浏览器。</p>
        <div className="swatch-row">
          {ACCENTS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`swatch${accent === item.id ? ' active' : ''}`}
              onClick={() => setAccent(item.id)}
              aria-pressed={accent === item.id}
            >
              <span className="swatch-dot" style={{ background: item.color }} />
              <span className="swatch-label">{item.label}</span>
              {accent === item.id && <span className="tag tag-ok">当前</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="zone">
        <h2 className="zone-title">02 · 新会话装饰</h2>
        <p className="empty-note">即时生效：控制新会话空态页面的装饰元素显示。</p>
        <div className="toggle-row">
          <span className="toggle-state">{decor ? '已显示' : '已隐藏'}</span>
          <button
            type="button"
            className={`btn${decor ? '' : ' btn-primary'}`}
            onClick={() => setDecor((v) => !v)}
          >
            {decor ? '隐藏装饰' : '显示装饰'}
          </button>
        </div>
      </div>

      <div className="zone">
        <h2 className="zone-title">03 · 语言、模式、侧栏与指针</h2>
        <table className="kv-table">
          <tbody>
            <tr>
              <th>语言</th>
              <td>中文</td>
            </tr>
            <tr>
              <th>模式</th>
              <td>深色（跟随底座控制台）</td>
            </tr>
            <tr>
              <th>侧栏</th>
              <td>固定五项 + 「更多」弹层（见 A-01 骨架）</td>
            </tr>
            <tr>
              <th>指针</th>
              <td>系统默认</td>
            </tr>
          </tbody>
        </table>
        <p className="empty-note">
          浅色模式、多语言与指针样式：当前运行时未提供对应端点，此状态仅为证据记录。
        </p>
      </div>
    </PageShell>
  )
}
