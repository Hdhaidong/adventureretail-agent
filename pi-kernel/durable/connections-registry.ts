// durable/connections-registry.ts — 连接底座(对齐 OpenWorker connections：账号/渠道/数据源接入状态)。
// 定位:零业务底座模块 —— 只登记「哪些账号/渠道/数据源接进来了、通不通、什么时候验过」,
// 不解释业务语义;真实凭据永不出本模块,只存脱敏账号与状态。
//
// 设计约束(与 business-registry / progress-list 同范式):
//   - append-only JSONL 落 connections.jsonl(connection.upserted / connection.removed),重启逐行回读;
//     半行/坏行/整文件读失败跳过,不阻断启动。
//   - 事件经 onEvent → capability.dataBus.publish('connection.registry', event) → SSE 直达面板。
//   - 红线:连接写操作仅宿主/UI(不作模型工具);模型只读面仅 connection_list。
//     健康检查由宿主/插件触发,AI 不得自报连接正常(与 PK-1 审批闸门同向)。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export type ConnectionKind = 'platform' | 'email' | 'im' | 'ads' | 'data'
export type ConnectionStatus = 'connected' | 'pending' | 'error' | 'unconfigured'

export interface ConnectionRecord {
  id: string
  name: string
  kind: ConnectionKind
  /** 脱敏账号/地址(如 maker***@example)；不得存密钥 */
  account?: string
  status: ConnectionStatus
  /** 最近一次健康检查是否通过；未检查过 = false */
  healthy: boolean
  /** 作用域/权限摘要(自由文本;不存 token) */
  scopes: string[]
  lastCheckAt?: string
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface ConnectionsSnapshot {
  connections: ConnectionRecord[]
  counts: { total: number; connected: number; pending: number; error: number; unconfigured: number }
}

export interface ConnectionsRegistryOptions {
  stateDir: string
  onEvent?: (event: { type: string; connection?: ConnectionRecord; id?: string; at: string }) => void
}

export interface ConnectionUpsertInput {
  id?: string
  name: string
  kind?: ConnectionKind
  account?: string
  status?: ConnectionStatus
  healthy?: boolean
  scopes?: string[]
  lastCheckAt?: string
  notes?: string
}

export interface ConnectionsRegistry {
  readonly extension: Extension
  upsert(input: ConnectionUpsertInput): ConnectionRecord
  remove(id: string): boolean
  get(id: string): ConnectionRecord | undefined
  list(filter?: { status?: ConnectionStatus; kind?: ConnectionKind; q?: string }): ConnectionRecord[]
  /** 宿主/插件健康检查回写(写仅宿主/UI;模型无此工具) */
  markChecked(id: string, healthy: boolean, at?: string): ConnectionRecord
  snapshot(): ConnectionsSnapshot
}

const KINDS: readonly ConnectionKind[] = ['platform', 'email', 'im', 'ads', 'data']
const STATUSES: readonly ConnectionStatus[] = ['connected', 'pending', 'error', 'unconfigured']

function nowIso(): string {
  return new Date().toISOString()
}

function newId(): string {
  return `con-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function createConnectionsRegistry(opts: ConnectionsRegistryOptions): ConnectionsRegistry {
  const stateDir = opts.stateDir.replaceAll('\\', '/')
  const file = join(stateDir, 'connections.jsonl').replaceAll('\\', '/')
  const connections = new Map<string, ConnectionRecord>()

  // ---- 重启回读(半行/坏行跳过) ----
  if (existsSync(file)) {
    try {
      for (const raw of readFileSync(file, 'utf8').split('\n')) {
        const text = raw.trim()
        if (!text) continue
        try {
          const event = JSON.parse(text) as { type?: string; connection?: ConnectionRecord; id?: string }
          if (event.type === 'connection.upserted' && event.connection?.id) connections.set(event.connection.id, event.connection)
          else if (event.type === 'connection.removed' && event.id) connections.delete(event.id)
        } catch {
          // 半行(并发写)跳过
        }
      }
    } catch {
      // 整文件读失败按空清单启动(不阻断)
    }
  }

  function append(event: Record<string, unknown>): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存态
    }
  }

  function publish(event: { type: string; connection?: ConnectionRecord; id?: string }): void {
    try {
      opts.onEvent?.({ ...event, at: nowIso() })
    } catch {
      // 事件消费方异常不影响记账
    }
  }

  function upsert(input: ConnectionUpsertInput): ConnectionRecord {
    const name = String(input.name ?? '').trim()
    if (!name) throw new Error('连接名称不能为空')
    const kind = input.kind ?? 'platform'
    if (!KINDS.includes(kind)) throw new Error(`未知连接类型「${kind}」，可选：${KINDS.join('/')}`)
    const status = input.status ?? 'unconfigured'
    if (!STATUSES.includes(status)) throw new Error(`未知连接状态「${status}」，可选：${STATUSES.join('/')}`)
    const existing = input.id ? connections.get(input.id) : undefined
    const at = nowIso()
    const connection: ConnectionRecord = {
      id: existing?.id ?? input.id ?? newId(),
      name,
      kind,
      ...(input.account !== undefined ? { account: input.account } : existing?.account !== undefined ? { account: existing.account } : {}),
      status,
      healthy: input.healthy ?? existing?.healthy ?? false,
      scopes: input.scopes ?? existing?.scopes ?? [],
      ...(input.lastCheckAt !== undefined ? { lastCheckAt: input.lastCheckAt } : existing?.lastCheckAt !== undefined ? { lastCheckAt: existing.lastCheckAt } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : existing?.notes !== undefined ? { notes: existing.notes } : {}),
      createdAt: existing?.createdAt ?? at,
      updatedAt: at,
    }
    connections.set(connection.id, connection)
    append({ type: 'connection.upserted', at, connection })
    publish({ type: 'connection.upserted', connection })
    return connection
  }

  function remove(id: string): boolean {
    if (!connections.has(id)) return false
    connections.delete(id)
    const at = nowIso()
    append({ type: 'connection.removed', at, id })
    publish({ type: 'connection.removed', id })
    return true
  }

  function get(id: string): ConnectionRecord | undefined {
    return connections.get(id)
  }

  function list(filter: { status?: ConnectionStatus; kind?: ConnectionKind; q?: string } = {}): ConnectionRecord[] {
    let out = [...connections.values()]
    if (filter.status) out = out.filter((c) => c.status === filter.status)
    if (filter.kind) out = out.filter((c) => c.kind === filter.kind)
    if (filter.q) {
      const q = filter.q.toLowerCase()
      out = out.filter((c) => [c.name, c.kind, c.account, c.notes].some((value) => value?.toLowerCase().includes(q)))
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }

  function markChecked(id: string, healthy: boolean, at?: string): ConnectionRecord {
    const existing = connections.get(id)
    if (!existing) throw new Error(`连接「${id}」不存在`)
    const checkedAt = at ?? nowIso()
    const next: ConnectionRecord = {
      ...existing,
      healthy,
      status: healthy ? 'connected' : existing.status === 'unconfigured' ? 'pending' : 'error',
      lastCheckAt: checkedAt,
      updatedAt: checkedAt,
    }
    connections.set(id, next)
    append({ type: 'connection.upserted', at: checkedAt, connection: next })
    publish({ type: 'connection.upserted', connection: next })
    return next
  }

  function snapshot(): ConnectionsSnapshot {
    const all = list()
    return {
      connections: all,
      counts: {
        total: all.length,
        connected: all.filter((c) => c.status === 'connected').length,
        pending: all.filter((c) => c.status === 'pending').length,
        error: all.filter((c) => c.status === 'error').length,
        unconfigured: all.filter((c) => c.status === 'unconfigured').length,
      },
    }
  }

  // ---- 模型只读工具(写仅宿主/UI) ----
  const connectionListTool = defineTool({
    name: 'connection_list',
    description: '查看连接(账号/渠道/数据源)的接入状态与健康度。只读。',
    parameters: Type.Object({
      status: Type.Optional(Type.String({ description: 'connected/pending/error/unconfigured' })),
      kind: Type.Optional(Type.String({ description: 'platform/email/im/ads/data' })),
    }),
    async execute(args) {
      const status = args.status as ConnectionStatus | undefined
      const kind = args.kind as ConnectionKind | undefined
      if (status && !STATUSES.includes(status)) {
        return { output: [{ type: 'text', text: `未知连接状态「${status}」，可选：${STATUSES.join('/')}` }] }
      }
      if (kind && !KINDS.includes(kind)) {
        return { output: [{ type: 'text', text: `未知连接类型「${kind}」，可选：${KINDS.join('/')}` }] }
      }
      const listOut = list({ ...(status ? { status } : {}), ...(kind ? { kind } : {}) })
      const text =
        listOut.length === 0
          ? '暂无连接(未登记)'
          : listOut
              .map(
                (c) =>
                  `${c.name} · ${c.kind} · ${c.status}${c.healthy ? ' · 健康' : ' · 待检查'}` +
                  `${c.account ? ` · ${c.account}` : ''}`,
              )
              .join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({
    name: 'connections-registry',
    tools: [connectionListTool],
  })

  return { extension, upsert, remove, get, list, markChecked, snapshot }
}
