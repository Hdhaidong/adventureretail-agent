// dsh-plugin/ops.mjs — DSH 路线的最小运营四件套（业务清单 + 连接）
// 与 PI 路线 durable/business-registry + connections-registry 同契约、同字段，
// 但零依赖单文件实现（DSH 插件不引入 pi-durable）。消息频道/任务沿用 DSH 宿主能力。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

function nowIso() {
  return new Date().toISOString()
}
function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

const BUSINESS_STATUSES = ['经营中', '筹备中', '暂停']
const CONNECTION_STATUSES = ['已连接', '待授权', '异常', '未配置']
const CONNECTION_KINDS = ['platform', 'email', 'im', 'ads', 'data']

export class DshOpsStore {
  constructor({ file } = {}) {
    this.file = file
    this.businesses = new Map()
    this.connections = new Map()
    this._load()
  }

  _load() {
    if (!this.file || !existsSync(this.file)) return
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8'))
      for (const b of raw.businesses ?? []) this.businesses.set(b.id, b)
      for (const c of raw.connections ?? []) this.connections.set(c.id, c)
    } catch {
      // 坏文件按空库启动
    }
  }

  persist() {
    if (!this.file) return
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(
        this.file,
        JSON.stringify({ businesses: [...this.businesses.values()], connections: [...this.connections.values()] }, null, 2),
        'utf8',
      )
    } catch {
      // 落盘失败不阻断
    }
  }

  // ---- 业务清单 ----
  upsertBusiness(input) {
    const name = String(input.name ?? '').trim()
    if (!name) throw new Error('业务线名称不能为空')
    if (input.status && !BUSINESS_STATUSES.includes(input.status)) throw new Error(`未知业务状态「${input.status}」`)
    const existing = input.id ? this.businesses.get(input.id) : [...this.businesses.values()].find((b) => b.name === name)
    const now = nowIso()
    const line = {
      id: existing?.id ?? input.id ?? newId('biz'),
      name,
      domain: input.domain ?? existing?.domain,
      status: input.status ?? existing?.status ?? '经营中',
      stage: input.stage ?? existing?.stage,
      owner: input.owner ?? existing?.owner,
      kpis: input.kpis ?? existing?.kpis ?? [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    this.businesses.set(line.id, line)
    this.persist()
    return line
  }

  listBusinesses() {
    return [...this.businesses.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  // ---- 连接 ----
  upsertConnection(input) {
    const name = String(input.name ?? '').trim()
    if (!name) throw new Error('连接名称不能为空')
    if (input.kind && !CONNECTION_KINDS.includes(input.kind)) throw new Error(`未知连接类型「${input.kind}」`)
    if (input.status && !CONNECTION_STATUSES.includes(input.status)) throw new Error(`未知连接状态「${input.status}」`)
    const existing = input.id ? this.connections.get(input.id) : [...this.connections.values()].find((c) => c.name === name)
    const now = nowIso()
    const connection = {
      id: existing?.id ?? input.id ?? newId('con'),
      name,
      kind: input.kind ?? existing?.kind ?? 'platform',
      account: input.account ?? existing?.account,
      status: input.status ?? existing?.status ?? '未配置',
      healthy: input.healthy ?? existing?.healthy ?? false,
      lastCheckAt: input.lastCheckAt ?? now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    this.connections.set(connection.id, connection)
    this.persist()
    return connection
  }

  listConnections() {
    return [...this.connections.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  overview() {
    const businesses = this.listBusinesses()
    const connections = this.listConnections()
    return {
      businesses,
      connections,
      counts: {
        businesses: businesses.length,
        active: businesses.filter((b) => b.status === '经营中').length,
        connections: connections.length,
        connected: connections.filter((c) => c.status === '已连接').length,
        errors: connections.filter((c) => c.status === '异常').length,
      },
    }
  }
}
