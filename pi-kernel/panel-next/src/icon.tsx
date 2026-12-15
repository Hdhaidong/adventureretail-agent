import type { JSX } from 'react'

/**
 * 侧栏图标集（solar-linear 风格：24 viewBox / stroke 1.7 / round join-cap）。
 * 内联 SVG path，零外部依赖，离线可用 —— 对齐星轨 Iconify solar 体系的视觉规格。
 */
export type IconName =
  | 'chat'
  | 'capabilities'
  | 'agents'
  | 'design'
  | 'automation'
  | 'email'
  | 'knowledge'
  | 'batch'
  | 'scenes'
  | 'model-settings'
  | 'agent-settings'
  | 'appearance'
  | 'more-options'
  | 'more'
  | 'pin'
  | 'pin-filled'
  | 'collapse'
  | 'expand'
  | 'settings'
  | 'bell'

const STROKE_PATHS: Record<string, string> = {
  chat: 'M20 4.5H4v11h4v4l5-4h7z',
  capabilities: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z',
  agents: 'M6 8h12a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3z',
  design: 'M3 21l4-1L20 7l-3-3L4 17z M14 6l3 3',
  automation: 'M13 2L4 14h6l-1 8 9-12h-6z',
  email: 'M4 6h16v12H4z M4 7l8 6 8-6',
  knowledge: 'M4 5a2 2 0 0 1 2-2h14v18H6a2 2 0 0 0-2 2z M20 17H6a2 2 0 0 0-2 2',
  batch: 'M12 3l9 5-9 5-9-5z M3 13l9 5 9-5',
  scenes: 'M4 5h16v14H4z M10 9l6 3-6 3z',
  'model-settings': 'M8 8h8v8H8z M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2',
  'agent-settings': 'M4 7h9M18 7h2M4 17h3M12 17h8 M16 5v4M8 15v4',
  appearance: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 3a9 9 0 0 1 0 18',
  'more-options': 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  more: 'M4 7h16M4 12h16M4 17h16',
  pin: 'M12 17v4 M7 4h10l-1.5 6.5 3 3H5.5l3-3z',
  collapse: 'M4 4h16v16H4z M9 4v16 M15 9l-3 3 3 3',
  expand: 'M4 4h16v16H4z M9 4v16 M12 9l3 3-3 3',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.5-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.5 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.5 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.5-2-1.5c.1-.4.1-.8.1-1.2z',
  bell: 'M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6z M10 19a2 2 0 0 0 4 0',
}

const EXTRA_NODES: Record<string, JSX.Element> = {
  agents: (
    <>
      <circle cx="9" cy="13" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="15" cy="13" r="0.6" fill="currentColor" stroke="none" />
    </>
  ),
  chat: <path d="M9 8.5h6M9 11.5h4" />,
}

export function NavIcon({ name, size = 18 }: { name: IconName | 'more' | 'pin' | 'pin-filled'; size?: number }) {
  const filled = name === 'pin-filled'
  const key = filled ? 'pin' : name
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={STROKE_PATHS[key] ?? ''} />
      {EXTRA_NODES[key]}
    </svg>
  )
}
