// durable/notification-center.ts — 站内信（持久化）与系统通知（瞬时）分离（AutoManus 参考）
// 定位：底座零业务 —— 站内信只存「类型/标题/正文/级别/payload/已读」，类型语义由宿主注入。
//
// 两类通知刻意不混：
//   - 站内信（in-app）：持久化到 notifications.jsonl，未读/已读、跨重启保留；
//     消费者是面板铃铛 / notification_list（只读）。
//   - 系统通知（system）：瞬时，不落盘；经 onSystem 回调由宿主接到 OS 通知 / SSE topic
//     'notification.system'（对应 AutoManus「系统通知」与「站内信」分离）。
//
// 红线：站内信写操作仅宿主/UI（push/markRead/markAllRead）；模型只持 notification_list 只读工具。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export type NotificationLevel = 'info' | 'warn' | 'error'

export interface InAppNotification {
  id: string
  /** 类型由宿主定义（approval / task / agent / system…），底座不解释 */
  type: string
  title: string
  body?: string
  level: NotificationLevel
  payload?: Record<string, unknown>
  createdAt: string
  readAt?: string
}

export interface NotificationSnapshot {
  notifications: InAppNotification[]
  counts: { total: number; unread: number; info: number; warn: number; error: number }
}

export interface NotificationCenterOptions {
  stateDir: string
  /** 系统通知出口（瞬时，不落盘）；宿主接到 OS 通知 / SSE */
  onSystem?: (event: { type: string; title: string; body?: string; level: NotificationLevel; payload?: Record<string, unknown>; at: string }) => void
  /** 站内信事件出口（落盘后广播） */
  onEvent?: (event: { kind: 'created' | 'read' | 'read-all'; notification?: InAppNotification; id?: string; at: string }) => void
}

export interface NotificationCenter {
  readonly extension: Extension
  push(input: { type: string; title: string; body?: string; level?: NotificationLevel; payload?: Record<string, unknown> }): InAppNotification
  /** 瞬时系统通知：不落盘 */
  system(input: { type: string; title: string; body?: string; level?: NotificationLevel; payload?: Record<string, unknown> }): void
  list(filter?: { unreadOnly?: boolean; type?: string; limit?: number }): InAppNotification[]
  unreadCount(): number
  markRead(id: string): InAppNotification | undefined
  markAllRead(): number
  snapshot(): NotificationSnapshot
  reload(): void
}

export class NotificationCenterImpl implements NotificationCenter {
  private file: string
  private notifications = new Map<string, InAppNotification>()
  private seq = 0

  constructor(private opts: NotificationCenterOptions) {
    this.file = join(opts.stateDir, 'notifications.jsonl').replaceAll('\\', '/')
    this.reload()
  }

  reload(): void {
    this.notifications.clear()
    this.seq = 0
    if (!existsSync(this.file)) return
    try {
      for (const raw of readFileSync(this.file, 'utf8').split('\n')) {
        const line = raw.trim()
        if (!line) continue
        try {
          const event = JSON.parse(line) as { kind?: string; notification?: InAppNotification; id?: string }
          if (event.kind === 'created' && event.notification?.id) {
            this.notifications.set(event.notification.id, event.notification)
            const numeric = Number(event.notification.id.replace(/^n-/, ''))
            if (Number.isFinite(numeric) && numeric > this.seq) this.seq = numeric
          } else if (event.kind === 'read' && event.id) {
            const existing = this.notifications.get(event.id)
            if (existing) this.notifications.set(event.id, { ...existing, readAt: new Date().toISOString() })
          } else if (event.kind === 'read-all') {
            const at = new Date().toISOString()
            for (const [id, notification] of this.notifications) {
              if (!notification.readAt) this.notifications.set(id, { ...notification, readAt: at })
            }
          }
        } catch {
          // 半行/坏行跳过
        }
      }
    } catch {
      // 整文件读失败按空箱启动
    }
  }

  private append(event: Record<string, unknown>): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      appendFileSync(this.file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存态，也不反复重试
    }
  }

  private emit(event: { kind: 'created' | 'read' | 'read-all'; notification?: InAppNotification; id?: string }): void {
    try {
      this.opts.onEvent?.({ ...event, at: new Date().toISOString() })
    } catch {
      // 消费方异常不影响记账
    }
  }

  push(input: {
    type: string
    title: string
    body?: string
    level?: NotificationLevel
    payload?: Record<string, unknown>
  }): InAppNotification {
    const title = String(input.title ?? '').trim()
    if (!title) throw new Error('站内信标题不能为空')
    const level = input.level ?? 'info'
    if (!['info', 'warn', 'error'].includes(level)) throw new Error(`未知通知级别「${level}」`)
    this.seq += 1
    const notification: InAppNotification = {
      id: `n-${this.seq}`,
      type: String(input.type ?? 'system'),
      title,
      ...(input.body !== undefined ? { body: input.body } : {}),
      level,
      ...(input.payload !== undefined ? { payload: input.payload } : {}),
      createdAt: new Date().toISOString(),
    }
    this.notifications.set(notification.id, notification)
    this.append({ kind: 'created', at: notification.createdAt, notification })
    this.emit({ kind: 'created', notification })
    return notification
  }

  system(input: { type: string; title: string; body?: string; level?: NotificationLevel; payload?: Record<string, unknown> }): void {
    const at = new Date().toISOString()
    try {
      this.opts.onSystem?.({
        type: String(input.type ?? 'system'),
        title: String(input.title ?? ''),
        ...(input.body !== undefined ? { body: input.body } : {}),
        level: input.level ?? 'info',
        ...(input.payload !== undefined ? { payload: input.payload } : {}),
        at,
      })
    } catch {
      // OS 通知失败不影响主流程
    }
  }

  list(filter: { unreadOnly?: boolean; type?: string; limit?: number } = {}): InAppNotification[] {
    let list = [...this.notifications.values()]
    if (filter.unreadOnly) list = list.filter((n) => !n.readAt)
    if (filter.type) list = list.filter((n) => n.type === filter.type)
    const sorted = list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return filter.limit ? sorted.slice(0, filter.limit) : sorted
  }

  unreadCount(): number {
    return [...this.notifications.values()].filter((n) => !n.readAt).length
  }

  markRead(id: string): InAppNotification | undefined {
    const notification = this.notifications.get(id)
    if (!notification || notification.readAt) return notification
    const next = { ...notification, readAt: new Date().toISOString() }
    this.notifications.set(id, next)
    this.append({ kind: 'read', at: next.readAt, id })
    this.emit({ kind: 'read', id })
    return next
  }

  markAllRead(): number {
    const at = new Date().toISOString()
    let changed = 0
    for (const [id, notification] of this.notifications) {
      if (!notification.readAt) {
        this.notifications.set(id, { ...notification, readAt: at })
        changed += 1
      }
    }
    if (changed > 0) {
      this.append({ kind: 'read-all', at })
      this.emit({ kind: 'read-all' })
    }
    return changed
  }

  snapshot(): NotificationSnapshot {
    const all = this.list()
    return {
      notifications: all,
      counts: {
        total: all.length,
        unread: all.filter((n) => !n.readAt).length,
        info: all.filter((n) => n.level === 'info').length,
        warn: all.filter((n) => n.level === 'warn').length,
        error: all.filter((n) => n.level === 'error').length,
      },
    }
  }

  get extension(): Extension {
    const center = this
    const listTool = defineTool({
      name: 'notification_list',
      description: '查看站内信（持久化通知：类型/标题/级别/已读）。只读。',
      parameters: Type.Object({
        unreadOnly: Type.Optional(Type.Boolean({ description: '只看未读' })),
        type: Type.Optional(Type.String({ description: '按类型过滤' })),
        limit: Type.Optional(Type.Number({ description: '条数，默认 20' })),
      }),
      async execute(args) {
        const list = center.list({
          ...(args.unreadOnly ? { unreadOnly: true } : {}),
          ...(args.type ? { type: args.type } : {}),
          ...(args.limit !== undefined ? { limit: args.limit } : { limit: 20 }),
        })
        const text =
          list.length === 0
            ? '暂无站内信'
            : list
                .map((n: InAppNotification) => `[${n.level}] ${n.readAt ? '已读' : '未读'} · ${n.type} · ${n.title}${n.body ? ` — ${n.body}` : ''}`)
                .join('\n')
        return { output: [{ type: 'text', text }] }
      },
    })
    return defineExtension({ name: 'notification-center', tools: [listTool] })
  }
}

export function createNotificationCenter(opts: NotificationCenterOptions): NotificationCenter {
  return new NotificationCenterImpl(opts)
}
