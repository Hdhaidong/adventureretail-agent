export const ACCENTS = [
  { id: 'blue', label: '品牌蓝', color: '#0a84ff' },
  { id: 'purple', label: '星芒紫', color: '#bf5af2' },
  { id: 'green', label: '信号绿', color: '#30d158' },
  { id: 'orange', label: '琥珀橙', color: '#ff9f0a' },
  { id: 'pink', label: '晨雾粉', color: '#ff375f' },
] as const

export type AccentId = (typeof ACCENTS)[number]['id']

export interface AppearanceState {
  accent: AccentId
  decor: boolean
}

const STORE_KEY = 'ar_console_appearance'

export function readAppearance(): AppearanceState {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (raw) {
      const saved = JSON.parse(raw) as { accent?: string; decor?: boolean }
      const accent = ACCENTS.some((a) => a.id === saved.accent)
        ? (saved.accent as AccentId)
        : 'blue'
      const decor = typeof saved.decor === 'boolean' ? saved.decor : true
      return { accent, decor }
    }
  } catch {
    /* ignore */
  }
  return { accent: 'blue', decor: true }
}

export function applyAppearance(state: AppearanceState): void {
  const root = document.documentElement
  root.dataset.accent = state.accent
  root.dataset.decor = state.decor ? 'on' : 'off'
}

export function saveAppearance(state: AppearanceState): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state))
  } catch {
    /* ignore */
  }
}
