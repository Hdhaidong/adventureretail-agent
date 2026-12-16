// durable/knowledge-pack.ts — 知识包底座（runtime-knowledge 式：版本化、独立目录、只读）
// 定位：底座零业务 —— 只负责「加载 / 检索 / 读取」版本化知识包；包内容由宿主/业务方提供。
// 借鉴：星轨 Astravia `runtime-knowledge`（知识能力独立成包）+ 本项目标准仓研究结论。
//
// 包格式（每个知识包一个目录）：
//   <dir>/pack.json
//   {
//     "id": "mic-platform",
//     "name": "中国制造网平台知识",
//     "version": "1.0.0",
//     "updatedAt": "2026-10-23",
//     "description": "...",
//     "entries": [
//       { "id": "overview", "title": "平台概览", "tags": ["平台"], "file": "overview.md", "sha256": "..." }
//     ]
//   }
// 说明：sha256 可选；提供则校验，不一致标记 integrity='mismatch'（不阻断加载，诚实暴露）。
// 红线：知识包只读（不提供写入工具）；AI 仅持 knowledge_list / knowledge_search / knowledge_read。

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export interface KnowledgeEntry {
  id: string
  title: string
  tags: string[]
  file: string
  content: string
  sha256: string
  integrity: 'ok' | 'unverified' | 'mismatch'
}

export interface KnowledgePack {
  id: string
  name: string
  version: string
  updatedAt?: string
  description?: string
  dir: string
  entries: KnowledgeEntry[]
  integrity: 'ok' | 'mismatch'
}

export interface KnowledgeSearchHit {
  packId: string
  id: string
  title: string
  tags: string[]
  snippet: string
  score: number
}

export interface KnowledgeRuntime {
  readonly extension: Extension
  packs(): Array<{ id: string; name: string; version: string; entries: number; integrity: 'ok' | 'mismatch'; dir: string }>
  list(packId?: string): KnowledgeEntry[]
  search(query: string, opts?: { packId?: string; limit?: number }): KnowledgeSearchHit[]
  read(packId: string, entryId: string): KnowledgeEntry | undefined
  reload(): void
}

export interface KnowledgeRuntimeOptions {
  /** 知识包目录列表（每个目录含 pack.json） */
  dirs?: string[]
  logger?: (level: 'info' | 'warn' | 'error', message: string) => void
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function snippet(content: string, query: string): string {
  const index = content.toLowerCase().indexOf(query.toLowerCase())
  if (index < 0) return content.slice(0, 120).replace(/\s+/g, ' ').trim()
  const start = Math.max(0, index - 40)
  const end = Math.min(content.length, index + query.length + 80)
  return `${start > 0 ? '…' : ''}${content.slice(start, end).replace(/\s+/g, ' ').trim()}${end < content.length ? '…' : ''}`
}

export function createKnowledgeRuntime(opts: KnowledgeRuntimeOptions = {}): KnowledgeRuntime {
  let packs: KnowledgePack[] = []
  const dirs = (opts.dirs ?? []).map((dir) => dir.replaceAll('\\', '/'))
  const logger = opts.logger ?? (() => {})

  function load(): void {
    const loaded: KnowledgePack[] = []
    // dirs 既可以是「单个知识包目录」，也可以是「包含多个知识包的根目录」
    const packDirs: string[] = []
    for (const root of dirs) {
      if (existsSync(join(root, 'pack.json'))) {
        packDirs.push(root)
        continue
      }
      try {
        for (const entry of readdirSync(root, { withFileTypes: true })) {
          if (entry.isDirectory() && existsSync(join(root, entry.name, 'pack.json'))) {
            packDirs.push(join(root, entry.name))
          }
        }
      } catch {
        logger('warn', `知识包根目录不可读：${root}`)
      }
    }

    for (const dir of packDirs) {
      const manifestFile = join(dir, 'pack.json')
      if (!existsSync(manifestFile)) {
        logger('warn', `知识包清单不存在，跳过：${manifestFile}`)
        continue
      }
      try {
        const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as {
          id?: string
          name?: string
          version?: string
          updatedAt?: string
          description?: string
          entries?: Array<{ id?: string; title?: string; tags?: string[]; file?: string; sha256?: string }>
        }
        if (!manifest.id || !Array.isArray(manifest.entries)) {
          logger('warn', `知识包清单缺 id/entries，跳过：${manifestFile}`)
          continue
        }
        let integrity: 'ok' | 'mismatch' = 'ok'
        const entries: KnowledgeEntry[] = []
        for (const raw of manifest.entries) {
          if (!raw?.id || !raw?.file) continue
          const file = join(dir, raw.file)
          if (!existsSync(file)) {
            logger('warn', `知识条目文件缺失：${file}`)
            continue
          }
          const content = readFileSync(file, 'utf8')
          const digest = sha256(content)
          const state = raw.sha256 ? (raw.sha256 === digest ? 'ok' : 'mismatch') : 'unverified'
          if (state === 'mismatch') integrity = 'mismatch'
          entries.push({
            id: raw.id,
            title: raw.title ?? raw.id,
            tags: Array.isArray(raw.tags) ? raw.tags : [],
            file: raw.file,
            content,
            sha256: digest,
            integrity: state,
          })
        }
        loaded.push({
          id: manifest.id,
          name: manifest.name ?? manifest.id,
          version: manifest.version ?? '0.0.0',
          ...(manifest.updatedAt ? { updatedAt: manifest.updatedAt } : {}),
          ...(manifest.description ? { description: manifest.description } : {}),
          dir,
          entries,
          integrity,
        })
      } catch (error) {
        logger('warn', `知识包加载失败（${dir}）：${String(error)}`)
      }
    }
    packs = loaded.sort((a, b) => a.id.localeCompare(b.id))
  }

  load()

  function packsView() {
    return packs.map((pack) => ({
      id: pack.id,
      name: pack.name,
      version: pack.version,
      entries: pack.entries.length,
      integrity: pack.integrity,
      dir: pack.dir,
    }))
  }

  function list(packId?: string): KnowledgeEntry[] {
    const scope = packId ? packs.filter((pack) => pack.id === packId) : packs
    return scope.flatMap((pack) => pack.entries.map((entry) => ({ ...entry })))
  }

  function search(query: string, opts2: { packId?: string; limit?: number } = {}): KnowledgeSearchHit[] {
    const q = String(query ?? '').trim().toLowerCase()
    if (!q) return []
    const limit = Math.min(Math.max(opts2.limit ?? 8, 1), 50)
    const hits: KnowledgeSearchHit[] = []
    for (const pack of packs) {
      if (opts2.packId && pack.id !== opts2.packId) continue
      for (const entry of pack.entries) {
        let score = 0
        if (entry.title.toLowerCase().includes(q)) score += 5
        if (entry.tags.some((tag) => tag.toLowerCase().includes(q))) score += 3
        if (entry.content.toLowerCase().includes(q)) score += 1
        if (score === 0) continue
        hits.push({
          packId: pack.id,
          id: entry.id,
          title: entry.title,
          tags: entry.tags,
          snippet: snippet(entry.content, q),
          score,
        })
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit)
  }

  function read(packId: string, entryId: string): KnowledgeEntry | undefined {
    const pack = packs.find((item) => item.id === packId)
    return pack?.entries.find((entry) => entry.id === entryId)
  }

  const knowledgeListTool = defineTool({
    name: 'knowledge_list',
    description: '列出已加载的知识包与条目（版本/完整性/标签）。只读。',
    parameters: Type.Object({
      packId: Type.Optional(Type.String({ description: '限定知识包 id' })),
    }),
    async execute(args) {
      const scope = args.packId ? packs.filter((pack) => pack.id === args.packId) : packs
      if (scope.length === 0) {
        return { output: [{ type: 'text', text: '暂无知识包（宿主未加载）' }] }
      }
      const text = scope
        .map(
          (pack) =>
            `[${pack.id}@${pack.version}] ${pack.name}（${pack.entries.length} 条，完整性 ${pack.integrity}）\n` +
            pack.entries.map((entry) => `- ${entry.id} · ${entry.title}${entry.tags.length ? ` · ${entry.tags.join('/')}` : ''}`).join('\n'),
        )
        .join('\n\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const knowledgeSearchTool = defineTool({
    name: 'knowledge_search',
    description: '在知识包中检索（标题/标签/正文），返回命中片段与分数。只读。',
    parameters: Type.Object({
      query: Type.String({ description: '检索词' }),
      packId: Type.Optional(Type.String({ description: '限定知识包 id' })),
      limit: Type.Optional(Type.Number({ description: '返回条数，默认 8' })),
    }),
    async execute(args) {
      const hits = search(args.query, {
        ...(args.packId ? { packId: args.packId } : {}),
        ...(args.limit !== undefined ? { limit: args.limit } : {}),
      })
      const text =
        hits.length === 0
          ? `未命中：${args.query}`
          : hits.map((hit) => `[${hit.packId}/${hit.id}] ${hit.title}（${hit.score}）\n  ${hit.snippet}`).join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const knowledgeReadTool = defineTool({
    name: 'knowledge_read',
    description: '读取指定知识条目的全文。只读。',
    parameters: Type.Object({
      packId: Type.String({ description: '知识包 id' }),
      entryId: Type.String({ description: '条目 id' }),
    }),
    async execute(args) {
      const entry = read(args.packId, args.entryId)
      if (!entry) {
        return { output: [{ type: 'text', text: `未找到知识条目：${args.packId}/${args.entryId}` }] }
      }
      return {
        output: [{ type: 'text', text: `# ${entry.title}\n\n${entry.content}` }],
      }
    },
  })

  const extension = defineExtension({ name: 'knowledge-runtime', tools: [knowledgeListTool, knowledgeSearchTool, knowledgeReadTool] })

  return {
    extension,
    packs: packsView,
    list,
    search,
    read,
    reload: load,
  }
}
