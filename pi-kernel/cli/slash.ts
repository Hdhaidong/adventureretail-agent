// cli/slash.ts — 斜杠命令实现(code 形态命令面)。
// 从 cli-main.ts 抽出导出:cli-main.ts 的 main() 在模块顶层无条件执行(import 即启动 REPL),
// headless 测试(test/selftest-dualform.ts)无法直接导入 —— 抽出后命令面可独立验证。
// 覆盖:/help /status /tools /tasks /drafts /approve /reject /channels /crm /brief。
// PK-1 红线:/approve /reject 为人工决策,仅宿主/UI 调用,决策人记录 host。

import { ADVENTURE_RETAIL_BRAND } from './cli-app.ts'
import type { CliApp } from './cli-app.ts'

export const HELP = `
命令:
  /help              显示本帮助
  /status            内核状态(模型/预算/能力指标/面板端口)
  /tools             已注册工具清单(读/写标记)
  /tasks             任务队列(list)
  /task new <频道> <标题>  从频道创建任务(WhatsApp/企业微信/Slack)
  /task [list]       任务队列(含频道来源)
  /drafts            审批闸门待审草稿(list)
  /approve <id>      批准草稿并经 outbox 投递(仅 pending;approved 状态可重试投递)
  /reject <id>       拒绝草稿(仅 pending) —— 人工决策,仅宿主/UI
  /channels          消息渠道目录(mock 占位 / 已接通)
  /business          业务清单(业务线/状态/阶段/主责/KPI)
  /connections       连接清单(账号/渠道/数据源接入状态)
  /knowledge [词]    知识包列表 / 检索(需 AR_KNOWLEDGE=1)
  /notifications     站内信(未读/最近);/notifications read <id> | read-all
  /persona [id]      Persona 硬规则：列出 / 切换（仅宿主/UI）
  /insights          业务洞察（阈值/趋势/停滞/断更）
  /exit | exit | quit 退出
其他输入 = 自然语言消息,回车提交;写操作将触发审批确认。`

export async function printSlash(app: CliApp, line: string): Promise<void> {
  const cmd = line.trim().toLowerCase()
  if (cmd === '/help' || cmd === 'help') {
    console.log(HELP)
    return
  }
  if (cmd === '/status') {
    const snap = app.capability.metrics.snapshot()
    console.log(`品牌    : ${ADVENTURE_RETAIL_BRAND.name} (code 版 REPL)`)
    console.log(`状态目录: ${app.stateDir}`)
    console.log(`面板    : http://127.0.0.1:${app.consolePort}`)
    console.log(`能力指标: requests=${snap.requests} tokens=${snap.tokens} cost=${snap.cost.toFixed(4)} agents=${snap.agents}`)
    console.log(`预算    : used=${snap.budget.used}/${snap.budget.limit}`)
    return
  }
  if (cmd === '/tools') {
    const writeSet = new Set(app.writeTools)
    const tools = app.registry.snapshot().tools().map(({ tool }) => tool.name)
    if (tools.length === 0) {
      console.log('(无已注册工具)')
      return
    }
    for (const name of [...new Set(tools)].sort()) {
      console.log(`${writeSet.has(name) ? '[写·需审]' : '[读]    '} ${name}`)
    }
    return
  }
  if (cmd === '/tasks') {
    const tasks = app.taskQueue?.list() ?? []
    if (tasks.length === 0) {
      console.log('(任务队列为空)')
      return
    }
    for (const t of tasks) console.log(`#${t.id.slice(0, 10)} [${t.status}] ${t.title} (next ${t.nextRunAt ?? '-'})`)
    return
  }
  if (cmd === '/drafts') {
    const drafts = (await app.draftGate?.list()) ?? []
    if (drafts.length === 0) {
      console.log('(无待审草稿)')
      return
    }
    for (const d of drafts) console.log(`#${d.id.slice(0, 10)} [${d.status}] ${d.kind} → ${d.rendered.to ?? d.rendered.channel}`)
    return
  }
  const head = cmd.split(/\s+/)[0]
  if (head === '/approve' || head === '/reject') {
    // PK-1 红线:审批是人工决策,仅宿主/UI 调用;决策人记录 host。
    // /approve = approve + deliver 完整闭环(AutoManus 语义:人工确认后再经 outbox 投递);
    // 已 approved 的草稿可再次 /approve 重试投递(deliver 幂等,投递器抛错保持 approved)。
    const id = line.trim().split(/\s+/)[1]
    if (!id) {
      console.log(`用法:${head} <草稿id>(/drafts 查看待审清单)`)
      return
    }
    if (!app.draftGate) {
      console.log('(审批闸门未装配)')
      return
    }
    try {
      if (head === '/reject') {
        const d = await app.draftGate.reject(id, 'host')
        console.log(`已拒绝 #${d.id}(${d.kind})`)
        return
      }
      const existing = app.draftGate.get(id)
      if (!existing) {
        console.log(`草稿不存在:${id}(/drafts 查看待审清单)`)
        return
      }
      if (existing.status === 'pending') {
        const d = await app.draftGate.approve(id, 'host')
        console.log(`已批准 #${d.id}(${d.kind}),投递中…`)
      } else if (existing.status === 'approved') {
        console.log(`#${id} 已批准,重试投递…`)
      } else {
        console.log(`#${id} 当前状态 ${existing.status},无需审批`)
        return
      }
      const sent = await app.draftGate.deliver(id)
      console.log(`已投递 #${sent.id} → ${sent.rendered.channel}${sent.rendered.to ? ` (${sent.rendered.to})` : ''}`)
    } catch (error) {
      console.log(`(操作失败:${String(error)};草稿保持原状态可重试)`)
    }
    return
  }
  if (cmd === '/channels') {
    if (!app.messageGateway) {
      console.log('(消息网关未装配)')
      return
    }
    const channels = app.messageGateway.channels()
    if (channels.length === 0) {
      console.log('(无渠道)')
      return
    }
    for (const c of channels) {
      console.log(`[${c.status === 'configured' ? '已接通' : 'mock 占位'}] ${c.brandName}(${c.id})`)
    }
    return
  }
  if (cmd === '/task' || cmd.startsWith('/task ')) {
    // 频道 → 任务管理(code 模式):仅宿主/UI 操作,任务由 taskQueue 落盘;AI 仍走 task_* 工具。
    if (!app.taskQueue) {
      console.log('(任务队列未装配)')
      return
    }
    const parts = line.trim().split(/\s+/)
    const sub = (parts[1] ?? 'list').toLowerCase()
    if (sub === 'list') {
      const tasks = app.taskQueue.list()
      if (tasks.length === 0) {
        console.log('(任务队列为空)')
        return
      }
      for (const task of tasks) {
        const marker = /\[channel:([^\]]+)\]/.exec(task.instructions)
        console.log(`#${task.id.slice(0, 10)} [${task.status}] ${task.title}${marker ? ` · 来源 ${marker[1]}` : ''}`)
      }
      return
    }
    if (sub === 'new') {
      const channelId = parts[2]
      const title = parts.slice(3).join(' ')
      if (!channelId || !title) {
        console.log('用法:/task new <频道id> <标题>(频道 id 见 /channels)')
        return
      }
      const channel = app.messageGateway?.channels().find((c) => c.id === channelId)
      if (!channel) {
        const available = app.messageGateway?.channels().map((c) => c.id).join('/') ?? '无'
        console.log(`未知频道:${channelId}(可用:${available})`)
        return
      }
      const task = app.taskQueue.create({
        title,
        instructions: `[channel:${channelId}] 处理来自 ${channel.brandName} 的消息：${title}`,
        createdBy: 'host',
      })
      console.log(`已创建任务 #${task.id.slice(0, 10)} [${task.status}] ${task.title}（来源 ${channel.brandName}）`)
      return
    }
    console.log('用法:/task [list] | /task new <频道id> <标题>')
    return
  }
  if (cmd === '/insights') {
    if (!app.insights) {
      console.log('(洞察未装配)')
      return
    }
    const snap = app.insights.snapshot() as {
      counts: { total: number; critical: number; warn: number; info: number; unacked: number }
      signals: number
    }
    console.log(`洞察 ${snap.counts.total}（critical ${snap.counts.critical} / warn ${snap.counts.warn} / info ${snap.counts.info}；未确认 ${snap.counts.unacked}；信号 ${snap.signals}）`)
    const items = app.insights.list() as Array<{ severity: string; title: string; detail: string }>
    for (const item of items) console.log(`- [${item.severity}] ${item.title} — ${item.detail}`)
    return
  }  if (cmd === '/persona' || cmd.startsWith('/persona ')) {
    if (!app.persona) {
      console.log('(persona 未装配)')
      return
    }
    const id = line.trim().split(/\s+/)[1]
    if (!id) {
      const current = app.persona.active()
      for (const item of app.persona.list()) {
        console.log(`${item.id === current ? '▶' : ' '} ${item.id} · ${item.name}${item.description ? ` — ${item.description}` : ''}`)
      }
      console.log(`当前：${current}（切换：/persona <id>，仅宿主/UI）`)
      return
    }
    try {
      const next = app.persona.select(id)
      console.log(`已切换 persona：${next.id} · ${next.name}`)
      for (const rule of next.rules) console.log(`  - ${rule}`)
    } catch (error) {
      console.log(error instanceof Error ? error.message : String(error))
    }
    return
  }
  if (cmd === '/notifications' || cmd.startsWith('/notifications ')) {
    if (!app.notifications) {
      console.log('(站内信未装配)')
      return
    }
    const parts = line.trim().split(/\s+/)
    const sub = (parts[1] ?? '').toLowerCase()
    if (sub === 'read-all') {
      const changed = app.notifications.markAllRead()
      console.log(`已全部标记已读（${changed} 条）`)
      return
    }
    if (sub === 'read') {
      const id = parts[2]
      if (!id) {
        console.log('用法:/notifications read <id>（id 见 /notifications 列表）')
        return
      }
      const notification = app.notifications.markRead(id)
      if (!notification) {
        console.log(`站内信不存在:${id}`)
        return
      }
      console.log(`已读：${notification.title}`)
      return
    }
    const list = app.notifications.list({ limit: 20 })
    console.log(`站内信 ${list.length} 条（未读 ${app.notifications.unreadCount()}）`)
    for (const item of list) {
      console.log(`- [${item.level}] ${item.readAt ? '已读' : '未读'} ${item.type}：${item.title}${item.body ? ` — ${item.body}` : ''}（#${item.id}）`)
    }
    return
  }
  if (cmd === '/knowledge' || cmd.startsWith('/knowledge ')) {
    if (!app.knowledge) {
      console.log('(知识包未装配:AR_KNOWLEDGE=1 启动)')
      return
    }
    const query = line.trim().split(/\s+/).slice(1).join(' ')
    if (!query) {
      const packs = app.knowledge.packs()
      if (packs.length === 0) {
        console.log('(无知识包)')
        return
      }
      for (const pack of packs) {
        console.log(`[${pack.id}@${pack.version}] ${pack.name}（${pack.entries} 条 · ${pack.integrity}）`)
        for (const entry of app.knowledge.list(pack.id)) {
          console.log(`  - ${entry.id} · ${entry.title}${entry.tags.length ? ` · ${entry.tags.join('/')}` : ''}`)
        }
      }
      return
    }
    const hits = app.knowledge.search(query, { limit: 8 })
    if (hits.length === 0) {
      console.log(`(未命中:${query})`)
      return
    }
    for (const hit of hits) console.log(`[${hit.packId}/${hit.id}] ${hit.title}（${hit.score}）\n  ${hit.snippet}`)
    return
  }
  if (cmd === '/business') {
    if (!app.business) {
      console.log('(业务清单底座未装配)')
      return
    }
    const snap = app.business.snapshot()
    console.log(`业务线 ${snap.counts.total}（经营中 ${snap.counts.active} / 暂停 ${snap.counts.paused} / 筹备中 ${snap.counts.planned}）`)
    for (const line of snap.lines) {
      const meta = [line.domain, line.status, line.stage, line.owner].filter(Boolean).join(' · ')
      console.log(`- ${line.name}${meta ? ` · ${meta}` : ''}`)
      if (line.kpis.length > 0) console.log(`  ${line.kpis.map((kpi) => `${kpi.label} ${kpi.value}`).join(' · ')}`)
    }
    return
  }
  if (cmd === '/connections') {
    if (!app.connections) {
      console.log('(连接底座未装配)')
      return
    }
    const snap = app.connections.snapshot()
    console.log(`连接 ${snap.counts.total}（已连接 ${snap.counts.connected} / 待授权 ${snap.counts.pending} / 异常 ${snap.counts.error} / 未配置 ${snap.counts.unconfigured}）`)
    for (const conn of snap.connections) {
      const account = conn.account ? ` · ${conn.account}` : ''
      console.log(`- [${conn.status}${conn.healthy ? ' · 健康' : ' · 待检查'}] ${conn.name}（${conn.kind}）${account}`)
    }
    return
  }
  console.log(`未知命令:${line}(输入 /help 查看命令)`)
}
