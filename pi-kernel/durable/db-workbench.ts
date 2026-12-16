// durable/db-workbench.ts — 数据库工作台（SQL 直连 / REST API 适配器）
// 定位：统一只读查询契约；写入不进模型工具（走草稿审批 + 宿主适配器）。
// 红线：SQL 仅 SELECT/WITH/EXPLAIN/PRAGMA 单语句；REST 仅 GET + 路径白名单。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export interface TableInfo {
  name: string
  columns?: string[]
}

export interface QueryInput {
  sql?: string
  path?: string
  params?: Record<string, string>
}

export interface DbAdapter {
  id: string
  kind: 'sql' | 'rest'
  label?: string
  schema(): Promise<TableInfo[]>
  query(input: QueryInput): Promise<{ rows: unknown[] }>
}

export interface DbWorkbench {
  readonly extension: Extension
  list(): Array<{ id: string; kind: 'sql' | 'rest'; label?: string }>
  schema(id: string): Promise<TableInfo[]>
  query(id: string, input: QueryInput): Promise<{ rows: unknown[] }>
}

const WRITE_RE = /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|merge|call|exec|vacuum|attach|detach)\b/i

export function assertReadOnlySql(sql: string): string {
  const text = String(sql ?? '').trim()
  if (!text) throw new Error('SQL 不能为空')
  const body = text.replace(/;\s*$/, '')
  if (body.includes(';')) throw new Error('只允许单条语句')
  if (!/^(select|with|explain|pragma)\b/i.test(body)) throw new Error('只允许 SELECT/WITH/EXPLAIN/PRAGMA')
  if (WRITE_RE.test(body)) throw new Error('检测到写关键字，已拒绝')
  return body
}

export function createSqlAdapter(input: {
  id: string
  label?: string
  query: (sql: string, params?: unknown[]) => Promise<unknown[]>
  schema?: () => Promise<TableInfo[]>
}): DbAdapter {
  if (!input.id) throw new Error('sql adapter 需要 id')
  return {
    id: input.id,
    kind: 'sql',
    ...(input.label ? { label: input.label } : {}),
    async schema() {
      return input.schema ? input.schema() : []
    },
    async query(q) {
      const sql = assertReadOnlySql(q.sql ?? '')
      const rows = await input.query(sql, q.params ? [q.params] : undefined)
      return { rows: Array.isArray(rows) ? rows : [rows] }
    },
  }
}

export function createRestAdapter(input: {
  id: string
  label?: string
  baseUrl: string
  headers?: Record<string, string>
  allowedPaths?: string[]
  fetchImpl?: typeof fetch
}): DbAdapter {
  if (!input.id) throw new Error('rest adapter 需要 id')
  const fetchImpl = input.fetchImpl ?? fetch
  const base = input.baseUrl.replace(/\/+$/, '')
  return {
    id: input.id,
    kind: 'rest',
    ...(input.label ? { label: input.label } : {}),
    async schema() {
      return [{ name: '(REST) 通过 db_query(path=...) 查询资源' }]
    },
    async query(q) {
      const path = String(q.path ?? '').trim()
      if (!path.startsWith('/')) throw new Error('REST path 必须以 / 开头')
      if (path.includes('..')) throw new Error('REST path 禁止 ..')
      if (input.allowedPaths?.length && !input.allowedPaths.some((prefix) => path.startsWith(prefix))) {
        throw new Error(`REST path 不在白名单:${path}`)
      }
      const url = new URL(base + path)
      for (const [key, value] of Object.entries(q.params ?? {})) url.searchParams.set(key, String(value))
      const response = await fetchImpl(url.toString(), { method: 'GET', headers: input.headers ?? {}, redirect: 'manual' })
      const text = await response.text()
      if (!response.ok) throw new Error(`REST ${response.status}: ${text.slice(0, 200)}`)
      let json: unknown
      try {
        json = text ? JSON.parse(text) : []
      } catch {
        throw new Error('REST 响应不是合法 JSON')
      }
      return { rows: Array.isArray(json) ? json : [json] }
    },
  }
}

export function createDbWorkbench(input: { adapters: DbAdapter[] }): DbWorkbench {
  const adapters = new Map<string, DbAdapter>()
  for (const adapter of input.adapters ?? []) adapters.set(adapter.id, adapter)

  function get(id: string): DbAdapter {
    const adapter = adapters.get(id)
    if (!adapter) throw new Error(`未知数据库适配器:${id}`)
    return adapter
  }

  const listTool = defineTool({
    name: 'db_adapters',
    description: '列出可用的数据库适配器（sql / rest）。只读。',
    parameters: Type.Object({}),
    async execute() {
      const items = [...adapters.values()]
      const text = items.length
        ? items.map((a) => `- ${a.id} (${a.kind})${a.label ? ` ${a.label}` : ''}`).join('\n')
        : '暂无数据库适配器'
      return { output: [{ type: 'text', text }] }
    },
  })

  const schemaTool = defineTool({
    name: 'db_schema',
    description: '查看某个适配器的表/资源结构。只读。',
    parameters: Type.Object({ adapter: Type.String({ description: '适配器 id' }) }),
    async execute(args) {
      const tables = await get(args.adapter).schema()
      return { output: [{ type: 'text', text: JSON.stringify(tables, null, 2) }] }
    },
  })

  const queryTool = defineTool({
    name: 'db_query',
    description: '只读查询：sql 适配器传 SELECT；rest 适配器传 GET path。',
    parameters: Type.Object({
      adapter: Type.String({ description: '适配器 id' }),
      sql: Type.Optional(Type.String({ description: 'SQL（仅 SELECT/WITH/EXPLAIN/PRAGMA）' })),
      path: Type.Optional(Type.String({ description: 'REST 路径，如 /rest/v1/orders?select=*' })),
      params: Type.Optional(Type.Record(Type.String(), Type.String(), { description: 'REST 查询参数' })),
    }),
    async execute(args) {
      const result = await get(args.adapter).query({
        ...(args.sql ? { sql: args.sql } : {}),
        ...(args.path ? { path: args.path } : {}),
        ...(args.params ? { params: args.params } : {}),
      })
      return { output: [{ type: 'text', text: JSON.stringify(result.rows, null, 2) }] }
    },
  })

  const extension = defineExtension({ name: 'db-workbench', tools: [listTool, schemaTool, queryTool] })

  return {
    extension,
    list: () => [...adapters.values()].map((a) => ({ id: a.id, kind: a.kind, ...(a.label ? { label: a.label } : {}) })),
    schema: (id) => get(id).schema(),
    query: (id, q) => get(id).query(q),
  }
}
