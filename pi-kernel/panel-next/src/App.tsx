import { useCallback, useEffect, useState } from 'react'
import { AppShell } from './AppShell'
import { applyAppearance, readAppearance } from './appearance'
import type { View } from './navigation'
import ChatPage from './pages/ChatPage'
import CapabilitiesPage from './pages/CapabilitiesPage'
import AgentsPage from './pages/AgentsPage'
import DesignPage from './pages/DesignPage'
import AutomationPage from './pages/AutomationPage'
import KnowledgePage from './pages/KnowledgePage'
import BatchPage from './pages/BatchPage'
import ScenesPage from './pages/ScenesPage'
import ModelSettingsPage from './pages/ModelSettingsPage'
import AgentSettingsPage from './pages/AgentSettingsPage'
import AppearancePage from './pages/AppearancePage'
import MoreOptionsPage from './pages/MoreOptionsPage'
import EmailPage from './pages/EmailPage'
import CredentialsPage from './pages/CredentialsPage'
import DocumentsPage from './pages/DocumentsPage'
import ArtifactsPage from './pages/ArtifactsPage'
import ChannelsPage from './pages/ChannelsPage'

const VIEWS: Record<View, () => JSX.Element> = {
  chat: ChatPage,
  capabilities: CapabilitiesPage,
  agents: AgentsPage,
  design: DesignPage,
  automation: AutomationPage,
  knowledge: KnowledgePage,
  batch: BatchPage,
  scenes: ScenesPage,
  credentials: CredentialsPage,
  documents: DocumentsPage,
  artifacts: ArtifactsPage,
  channels: ChannelsPage,
  'model-settings': ModelSettingsPage,
  'agent-settings': AgentSettingsPage,
  appearance: AppearancePage,
  'more-options': MoreOptionsPage,
  email: EmailPage,
}

/** 星轨路由表（真实路径，History API；/skills、/plugins 旧入口重定向 /abilities） */
const ROUTES: Array<{ prefix: string; view: View }> = [
  { prefix: '/automation', view: 'automation' },
  { prefix: '/knowledge', view: 'knowledge' },
  { prefix: '/abilities', view: 'capabilities' },
  { prefix: '/skills', view: 'capabilities' },
  { prefix: '/plugins', view: 'capabilities' },
  { prefix: '/batch-tasks', view: 'batch' },
  { prefix: '/workspace/ar/email', view: 'email' },
  { prefix: '/workspace/ar/credentials', view: 'credentials' },
  { prefix: '/workspace/ar/documents', view: 'documents' },
  { prefix: '/workspace/ar/artifacts', view: 'artifacts' },
  { prefix: '/workspace/ar/channels', view: 'channels' },
  { prefix: '/workspace/ar/agents', view: 'agents' },
  { prefix: '/workspace/ar/scenes', view: 'scenes' },
  { prefix: '/workspace/ar/design', view: 'design' },
  { prefix: '/settings/models', view: 'model-settings' },
  { prefix: '/settings/context', view: 'agent-settings' },
  { prefix: '/settings/appearance', view: 'appearance' },
  { prefix: '/settings/more', view: 'more-options' },
]

const VIEW_PATHS: Record<View, string> = {
  chat: '/',
  automation: '/automation',
  knowledge: '/knowledge',
  capabilities: '/abilities',
  batch: '/batch-tasks',
  email: '/workspace/ar/email',
  credentials: '/workspace/ar/credentials',
  documents: '/workspace/ar/documents',
  artifacts: '/workspace/ar/artifacts',
  channels: '/workspace/ar/channels',
  agents: '/workspace/ar/agents',
  scenes: '/workspace/ar/scenes',
  design: '/workspace/ar/design',
  'model-settings': '/settings/models',
  'agent-settings': '/settings/context',
  appearance: '/settings/appearance',
  'more-options': '/settings/more',
}

function viewFromLocation(): View {
  const p = window.location.pathname.replace(/\/+$/, '') || '/'
  if (p === '/new-session' || p.startsWith('/new-session/')) return 'chat'
  if (p === '/') {
    // 兼容旧 ?view=<id> 深链
    const q = new URLSearchParams(window.location.search).get('view')
    if (q && q in VIEWS) return q as View
    return 'chat'
  }
  for (const r of ROUTES) {
    if (p === r.prefix || p.startsWith(r.prefix + '/')) return r.view
  }
  return 'chat'
}

export default function App() {
  const [view, setView] = useState<View>(() => viewFromLocation())

  useEffect(() => {
    applyAppearance(readAppearance())
  }, [])

  useEffect(() => {
    const onPop = () => setView(viewFromLocation())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const navigate = useCallback((next: View) => {
    setView(next)
    const path = VIEW_PATHS[next]
    if (window.location.pathname !== path) window.history.pushState(null, '', path)
  }, [])

  const Current = VIEWS[view]

  return (
    <AppShell view={view} onNavigate={navigate}>
      <Current />
    </AppShell>
  )
}

