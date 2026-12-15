// dsh-plugin/panel.mjs — DSH 侧通用 Agent 面板：直接托管 PI 的 panel/ 静态资源，
// 注入 API base，并按 PI 投影形状提供只读 API（业务/连接/知识/通知/Persona/Webhook/洞察）。
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache' })
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

async function readBody(req) {
  let data = ''
  for await (const chunk of req) data += chunk
  if (!data) return {}
  try {
    return JSON.parse(data)
  } catch {
    return {}
  }
}

export function createAgentPanel({ panelDir, data, ops, base = '/agent-dsh', logger = () => {} }) {
  const root = normalize(panelDir)
  const prefix = base.replace(/\/+$/, '')

  function panelHtml() {
    const file = join(root, 'index.html')
    if (!existsSync(file)) return '<h1>panel not found</h1>'
    const html = readFileSync(file, 'utf8')
    const inject = `<script>try{localStorage.setItem('adventure-console.cfg.v1',JSON.stringify({api:location.origin+${JSON.stringify(prefix)},token:''}))}catch(e){}</script>`
    return html.replace('</head>', `${inject}</head>`)
  }

  function staticFile(sub, res) {
    const rel = decodeURIComponent(sub.replace(/^\/+/, ''))
    if (!rel || rel.includes('..')) return send(res, 404, { error: 'not found' })
    const file = normalize(join(root, rel))
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, { error: 'not found' })
    send(res, 200, readFileSync(file), MIME[extname(file)] ?? 'application/octet-stream')
  }

  async function api(path, url, req, res) {
    if (path === '/api/overview') {
      const counts = data.notificationCounts()
      return send(res, 200, {
        brand: 'Adventure Retail · DSH',
        sessions: 0,
        tasks: 0,
        drafts: 0,
        channels: 0,
        unread: counts.unread,
        businesses: ops.listBusinesses().length,
        connections: ops.listConnections().length,
      })
    }
    if (path === '/api/businesses') return send(res, 200, { enabled: true, businesses: ops.listBusinesses() })
    if (path === '/api/connections') return send(res, 200, { enabled: true, connections: ops.listConnections() })
    if (path === '/api/knowledge') return send(res, 200, { enabled: true, packs: data.knowledgePacks(), entries: [] })
    if (path === '/api/notifications' && req.method === 'GET') {
      return send(res, 200, {
        enabled: true,
        notifications: data.notificationList({ unreadOnly: url.searchParams.get('unreadOnly') === '1' }),
        counts: data.notificationCounts(),
      })
    }
    if (path === '/api/notifications' && req.method === 'POST') {
      const body = await readBody(req)
      const item = data.pushNotification({ type: body.type, title: body.title ?? '通知', body: body.body, level: body.level })
      return send(res, 201, { notification: item })
    }
    if (path === '/api/notifications/read-all' && req.method === 'POST') {
      return send(res, 200, { changed: data.markAllRead() })
    }
    if (/^\/api\/notifications\/[^/]+\/read$/.test(path) && req.method === 'POST') {
      const id = decodeURIComponent(path.split('/')[3])
      const item = data.markRead(id)
      return item ? send(res, 200, { notification: item }) : send(res, 404, { error: 'not found' })
    }
    if (path === '/api/persona' && req.method === 'GET') {
      return send(res, 200, { enabled: true, active: data.personaActive(), personas: data.personaList() })
    }
    if (path === '/api/persona' && req.method === 'PUT') {
      const body = await readBody(req)
      try {
        return send(res, 200, { persona: data.selectPersona(String(body.id ?? '')) })
      } catch (error) {
        return send(res, 400, { error: String(error instanceof Error ? error.message : error) })
      }
    }
    if (path === '/api/webhooks') {
      const snapshot = data.webhookSnapshot()
      return send(res, 200, { enabled: true, subscriptions: snapshot.subscriptions, inboundSources: [] })
    }
    if (path === '/api/webhooks/deliveries') {
      return send(res, 200, { enabled: true, deliveries: data.webhookSnapshot().deliveries })
    }
    if (path === '/api/insights') {
      const insights = data.insightList()
      return send(res, 200, { enabled: false, insights, counts: { total: insights.length, critical: 0, warn: 0, info: 0, unacked: 0 }, signals: 0, rules: 0 })
    }
    if (path === '/api/tasks' && req.method === 'GET') {
      const list = data.listTasks()
      return send(res, 200, { enabled: true, scheduling: 'running', tasks: list, submissions: [], queue: list })
    }
    if (path === '/api/tasks' && req.method === 'POST') {
      const body = await readBody(req)
      const task = data.createTask({ title: body.title, instructions: body.instructions, createdBy: 'host' })
      return send(res, 201, { task })
    }
    if (path === '/api/drafts' && req.method === 'GET') {
      return send(res, 200, { enabled: true, drafts: data.listDrafts() })
    }
    if (/^\/api\/drafts\/[^/]+\/(approve|reject)$/.test(path) && req.method === 'POST') {
      const parts = path.split('/')
      const draft = data.decideDraft(decodeURIComponent(parts[3]), parts[4])
      return draft ? send(res, 200, { draft }) : send(res, 404, { error: 'draft not found' })
    }
    if (path === '/api/channels' && req.method === 'GET') {
      const channels = data.channels()
      const totals = {
        channels: channels.length,
        inbound: channels.reduce((sum, c) => sum + c.inbound, 0),
        outbound: channels.reduce((sum, c) => sum + c.outbound, 0),
        unread: 0,
      }
      return send(res, 200, { enabled: true, channels, totals })
    }
    if (/^\/api\/channels\/[^/]+\/history$/.test(path) && req.method === 'GET') {
      const id = decodeURIComponent(path.split('/')[3])
      return send(res, 200, { enabled: true, channel: id, messages: data.channelMessages(id) })
    }
    if (/^\/api\/channels\/[^/]+\/message$/.test(path) && req.method === 'POST') {
      const id = decodeURIComponent(path.split('/')[3])
      const body = await readBody(req)
      const message = data.appendMessage(id, { text: body.text, direction: 'out' })
      return send(res, 201, { ok: true, message })
    }
    // 面板其它页（模板/数据/计量）在 DSH 侧尚未接：诚实降级
    return send(res, 200, { enabled: false })
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname === prefix || url.pathname === `${prefix}/` ? '' : url.pathname.slice(prefix.length)
    try {
      if (path === '' || path === '/') return send(res, 200, panelHtml(), 'text/html; charset=utf-8')
      if (path.startsWith('/api/')) return await api(path, url, req, res)
      return staticFile(path, res)
    } catch (error) {
      logger('error', `panel error: ${String(error)}`)
      try {
        send(res, 500, { error: 'panel error' })
      } catch {
        /* headers sent */
      }
    }
  }

  return { handle, panelHtml, base: prefix }
}
