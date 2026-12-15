// dsh-plugin/base-data.mjs — DSH 侧通用数据（知识包/通知/Persona/Webhook/洞察）
// 只做 JSON 读取与宿主写操作；不依赖 PI 的 TS 模块，字段与 PI 投影对齐。
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const BUILTIN_PERSONAS = [
  {
    id: 'default',
    name: '默认',
    description: '通用基线：直接、克制、不编造',
    rules: ['回答先给结论，再给依据；不绕弯。', '引用具体数字；没有数据就如实说没有。', '写操作必须经审批；被拒后不自行重试。'],
  },
  {
    id: 'ops',
    name: '运营',
    description: '运营值守：一次一步、异常优先、数字说话',
    rules: ['一次只推进一步管线；阶段跃迁必须过守卫。', '异常优先：先报断货/超时/超耗。', '所有结论带数字；数据不足时明说。', '写操作先说明影响再请求审批。'],
  },
  {
    id: 'analyst',
    name: '分析',
    description: '分析视角：拆口径、给区间、标注不确定性',
    rules: ['先声明数据口径与时间窗口。', '给区间与置信度，避免单点断言。', '区分已知事实/推断/未知。'],
  },
]

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJson(file, value) {
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(value, null, 2), 'utf8')
  } catch {
    /* ignore */
  }
}

export function createBaseData({ dataDir }) {
  const dir = String(dataDir).replaceAll('\\', '/')
  const notificationsFile = join(dir, 'notifications.json')
  const personaFile = join(dir, 'persona.json')
  const webhooksFile = join(dir, 'webhooks.json')
  const insightsFile = join(dir, 'insights.json')
  const knowledgeRoot = join(dir, 'knowledge')
  const tasksFile = join(dir, 'tasks.json')
  const draftsFile = join(dir, 'drafts.json')
  const messagesFile = join(dir, 'messages.json')
  let tasks = readJson(tasksFile, [])
  if (!Array.isArray(tasks)) tasks = []
  let drafts = readJson(draftsFile, [])
  if (!Array.isArray(drafts)) drafts = []
  let messages = readJson(messagesFile, [])
  if (!Array.isArray(messages)) messages = []

  let notifications = readJson(notificationsFile, [])
  if (!Array.isArray(notifications)) notifications = []
  let personaState = readJson(personaFile, { active: 'default' })

  function notificationList({ unreadOnly } = {}) {
    return notifications
      .filter((n) => (unreadOnly ? !n.readAt : true))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  }

  function notificationCounts() {
    return {
      total: notifications.length,
      unread: notifications.filter((n) => !n.readAt).length,
      info: notifications.filter((n) => n.level === 'info').length,
      warn: notifications.filter((n) => n.level === 'warn').length,
      error: notifications.filter((n) => n.level === 'error').length,
    }
  }

  function pushNotification({ type = 'system', title, body, level = 'info' }) {
    const item = {
      id: `n-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`,
      type,
      title: String(title ?? '通知'),
      ...(body ? { body: String(body) } : {}),
      level,
      createdAt: new Date().toISOString(),
    }
    notifications.push(item)
    writeJson(notificationsFile, notifications)
    return item
  }

  function markRead(id) {
    const item = notifications.find((n) => n.id === id)
    if (item && !item.readAt) {
      item.readAt = new Date().toISOString()
      writeJson(notificationsFile, notifications)
    }
    return item
  }

  function markAllRead() {
    const at = new Date().toISOString()
    let changed = 0
    for (const item of notifications) {
      if (!item.readAt) {
        item.readAt = at
        changed += 1
      }
    }
    if (changed) writeJson(notificationsFile, notifications)
    return changed
  }

  function personaList() {
    return BUILTIN_PERSONAS
  }

  function personaActive() {
    return BUILTIN_PERSONAS.some((p) => p.id === personaState.active) ? personaState.active : 'default'
  }

  function selectPersona(id) {
    if (!BUILTIN_PERSONAS.some((p) => p.id === id)) throw new Error(`未知 persona:${id}`)
    personaState = { active: id }
    writeJson(personaFile, personaState)
    return BUILTIN_PERSONAS.find((p) => p.id === id)
  }

  function knowledgePacks() {
    if (!existsSync(knowledgeRoot)) return []
    const packs = []
    for (const name of readdirSync(knowledgeRoot, { withFileTypes: true })) {
      if (!name.isDirectory()) continue
      const manifest = readJson(join(knowledgeRoot, name.name, 'pack.json'), null)
      if (!manifest?.id) continue
      packs.push({
        id: manifest.id,
        name: manifest.name ?? manifest.id,
        version: manifest.version ?? '0.0.0',
        entries: Array.isArray(manifest.entries) ? manifest.entries.length : 0,
        integrity: 'unverified',
      })
    }
    return packs.sort((a, b) => a.id.localeCompare(b.id))
  }

  function listTasks() {
    return tasks
  }

  function createTask({ title, instructions, createdBy = 'host' }) {
    const item = {
      id: `t-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 5)}`,
      title: String(title ?? '任务'),
      instructions: String(instructions ?? ''),
      createdBy,
      status: 'pending',
      createdAt: new Date().toISOString(),
    }
    tasks.push(item)
    writeJson(tasksFile, tasks)
    return item
  }

  function listDrafts() {
    return drafts
  }

  function decideDraft(id, action) {
    const item = drafts.find((d) => d.id === id)
    if (!item) return undefined
    if (action === 'approve' || action === 'reject') {
      item.status = action === 'approve' ? 'approved' : 'rejected'
      item.decidedAt = new Date().toISOString()
      writeJson(draftsFile, drafts)
    }
    return item
  }

  function channels() {
    const base = [
      { id: 'feishu', name: '飞书', status: 'mock' },
      { id: 'wecom', name: '企业微信', status: 'mock' },
      { id: 'whatsapp', name: 'WhatsApp', status: 'mock' },
    ]
    return base.map((channel) => {
      const list = messages.filter((m) => m.channel === channel.id)
      return {
        ...channel,
        inbound: list.filter((m) => m.direction === 'in').length,
        outbound: list.filter((m) => m.direction === 'out').length,
        unread: 0,
        lastAt: list.length ? list[list.length - 1].at : null,
      }
    })
  }

  function channelMessages(channel) {
    return messages.filter((m) => m.channel === channel)
  }

  function appendMessage(channel, { text, direction = 'out' }) {
    const item = {
      id: `m-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 5)}`,
      channel,
      direction,
      text: String(text ?? ''),
      at: new Date().toISOString(),
    }
    messages.push(item)
    writeJson(messagesFile, messages)
    return item
  }

  function webhookSnapshot() {
    const raw = readJson(webhooksFile, { subscriptions: [], deliveries: [] })
    return {
      subscriptions: Array.isArray(raw.subscriptions) ? raw.subscriptions.map((s) => ({ ...s, secretSet: Boolean(s.secret) })) : [],
      deliveries: Array.isArray(raw.deliveries) ? raw.deliveries : [],
    }
  }

  function insightList() {
    const raw = readJson(insightsFile, [])
    return Array.isArray(raw) ? raw : []
  }

  return {
    notificationList,
    notificationCounts,
    pushNotification,
    markRead,
    markAllRead,
    personaList,
    personaActive,
    selectPersona,
    knowledgePacks,
    listTasks,
    createTask,
    listDrafts,
    decideDraft,
    channels,
    channelMessages,
    appendMessage,
    webhookSnapshot,
    insightList,
  }
}
