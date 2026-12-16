// durable/documents-native.ts — documents 模块(补 OpenWork documents 集成缺口,对齐「不抄 42 包」三件套之二)。
// 机制层语义:命名文本文档 + 版本修订历史 + 标题/正文检索 —— 纯机制,不解释文档内容(零业务)。
// 真相源 = defineDoc ar.documents.registry(session 单例);create/update/get/list/search/remove 经 harness 事务读写。
// 工具面只读:documents_list / documents_read / documents_search —— 写仅服务 API(宿主/UI)。
// 修订历史:每次 update 追加 {rev, at, content},保留最近 10 版(防 Doc 膨胀)。

import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

export type DocumentRevision = {
  rev: number
  at: string
  content: string
}

export type DocumentRecord = {
  id: string
  title: string
  tags: string[]
  content: string
  rev: number
  createdAt: string
  updatedAt: string
  /** 最近 10 版修订(含当前版之前的版本;当前内容在 content 字段) */
  history: DocumentRevision[]
}

const HISTORY_CAP = 10

type RegistryState = {
  docs: DocumentRecord[]
}

function initialRegistry(): RegistryState {
  return { docs: [] }
}

export const DocumentsRegistryDoc = defineDoc<RegistryState>({
  kind: 'ar.documents.registry',
  version: 1,
  scope: 'session',
  initial: initialRegistry,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.documents.registry: 无法迁移版本 ${fromVersion}`)
    return value as RegistryState
  },
})

export interface DocumentMetaRow {
  id: string
  title: string
  tags: string[]
  rev: number
  bytes: number
  createdAt: string
  updatedAt: string
}

export interface NativeDocumentsService {
  readonly extension: Extension
  create(id: string, title: string, content: string, opts?: { tags?: string[] }): Promise<DocumentRecord>
  update(id: string, content: string, opts?: { title?: string; tags?: string[] }): Promise<DocumentRecord>
  get(id: string): Promise<DocumentRecord | null>
  list(): Promise<DocumentMetaRow[]>
  search(query: string): Promise<Array<{ id: string; title: string; rev: number; snippet: string }>>
  remove(id: string): Promise<boolean>
}

export function createNativeDocuments(harness: Harness): NativeDocumentsService {
  const context: Context = BACKGROUND_CONTEXT

  function mutate<T>(change: (store: RegistryState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(DocumentsRegistryDoc)
      // JSON 洗白:把 tracker 代理洗成纯数据(structuredClone 对 proxy 抛 DataCloneError,实测弃用)
      return JSON.parse(JSON.stringify(change(doc))) as T
    }, context)
  }

  async function readRegistry(): Promise<RegistryState> {
    const snapshot = await harness.snapshot(DocumentsRegistryDoc, context)
    return snapshot ?? initialRegistry()
  }

  function snippetOf(content: string, query: string): string {
    const idx = content.toLowerCase().indexOf(query.toLowerCase())
    if (idx < 0) return content.slice(0, 80)
    const start = Math.max(0, idx - 20)
    return `${start > 0 ? '…' : ''}${content.slice(start, idx + query.length + 40)}…`
  }

  async function createDoc(id: string, title: string, content: string, opts?: { tags?: string[] }): Promise<DocumentRecord> {
    if (!id) throw new Error('documents: id 不能为空')
    const now = new Date().toISOString()
    const record: DocumentRecord = {
      id,
      title: title || id,
      tags: [...(opts?.tags ?? [])],
      content,
      rev: 1,
      createdAt: now,
      updatedAt: now,
      history: [],
    }
    await mutate((store) => {
      if (store.docs.some((d) => d.id === id)) throw new Error(`documents: 已存在 ${id}(先 remove 或改 id)`)
      store.docs.push(record)
      return true
    })
    return record
  }

  async function updateDoc(id: string, content: string, opts?: { title?: string; tags?: string[] }): Promise<DocumentRecord> {
    await mutate((store) => {
      const doc = store.docs.find((d) => d.id === id)
      if (!doc) throw new Error(`documents: 未知文档 ${id}`)
      doc.history.push({ rev: doc.rev, at: doc.updatedAt, content: doc.content })
      if (doc.history.length > HISTORY_CAP) doc.history.splice(0, doc.history.length - HISTORY_CAP)
      doc.content = content
      doc.rev += 1
      doc.updatedAt = new Date().toISOString()
      if (opts?.title) doc.title = opts.title
      if (opts?.tags) doc.tags = [...opts.tags]
      return true
    })
    // 读回走 snapshot(纯数据),不经事务代理
    const doc = await getDoc(id)
    return doc!
  }

  async function getDoc(id: string): Promise<DocumentRecord | null> {
    const { docs } = await readRegistry()
    const doc = docs.find((d) => d.id === id)
    return doc ? { ...doc, history: [...doc.history], tags: [...doc.tags] } : null
  }

  async function listDocs(): Promise<DocumentMetaRow[]> {
    const { docs } = await readRegistry()
    return docs
      .map((d) => ({
        id: d.id,
        title: d.title,
        tags: [...d.tags],
        rev: d.rev,
        bytes: Buffer.byteLength(d.content, 'utf8'),
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      }))
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
  }

  async function searchDocs(query: string): Promise<Array<{ id: string; title: string; rev: number; snippet: string }>> {
    if (!query) return []
    const { docs } = await readRegistry()
    const q = query.toLowerCase()
    return docs
      .filter((d) => d.id.toLowerCase().includes(q) || d.title.toLowerCase().includes(q) || d.content.toLowerCase().includes(q) || d.tags.some((t) => t.toLowerCase().includes(q)))
      .map((d) => ({ id: d.id, title: d.title, rev: d.rev, snippet: snippetOf(d.content, query) }))
  }

  async function removeDoc(id: string): Promise<boolean> {
    let removed = false
    await mutate((store) => {
      const before = store.docs.length
      store.docs = store.docs.filter((d) => d.id !== id)
      removed = store.docs.length < before
      return true
    })
    return removed
  }

  const listTool = defineTool({
    name: 'documents_list',
    description: '列出文档(id/标题/版本/字节数)',
    parameters: Type.Object({}),
    async execute() {
      const rows = await listDocs()
      const text = rows.length
        ? rows.map((r) => `- ${r.id}「${r.title}」 rev${r.rev} ${r.bytes}B ${r.tags.length ? `[${r.tags.join(',')}]` : ''}`).join('\n')
        : '(无文档)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const readTool = defineTool({
    name: 'documents_read',
    description: '读一篇文档全文(含版本号)',
    parameters: Type.Object({ id: Type.String() }),
    async execute(args) {
      const doc = await getDoc(args.id)
      if (!doc) return { output: [{ type: 'text', text: `[未找到] ${args.id}` }] }
      return { output: [{ type: 'text', text: `# ${doc.title} (rev${doc.rev})\n${doc.content}` }] }
    },
  })

  const searchTool = defineTool({
    name: 'documents_search',
    description: '按 id/标题/正文/标签子串检索文档,返回片段',
    parameters: Type.Object({ query: Type.String() }),
    async execute(args) {
      const rows = await searchDocs(args.query)
      const text = rows.length
        ? rows.map((r) => `- ${r.id}「${r.title}」rev${r.rev}: ${r.snippet.replaceAll('\n', ' ')}`).join('\n')
        : `(无命中:${args.query})`
      return { output: [{ type: 'text', text }] }
    },
  })

  // 扩展装配:工具面只读三件;写能力仅服务 API(宿主/UI)
  const extension = defineExtension({ name: 'documents', tools: [listTool, readTool, searchTool] })

  return {
    extension,
    create: createDoc,
    update: updateDoc,
    get: getDoc,
    list: listDocs,
    search: searchDocs,
    remove: removeDoc,
  }
}
