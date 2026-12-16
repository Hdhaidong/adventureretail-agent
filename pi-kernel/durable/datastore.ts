// durable/datastore.ts — 本地仓存储原语(dd 系列,数据下达模块底座)。
// 设计决策(源自 SPEC-base-modules-v1 模块③ + 星轨 ingest-round 形态):
//   - raws 内容寻址: <stateDir>/datastore/raws/<hash前2位>/<hash> 存原始文件,
//     内容寻址天然去重 —— 同内容跨包复用,零重复存储。
//   - index.json: { packs: { [pack]: { version, files, meta } } } 启动回读恢复,
//     sync 收尾重建写入一次(规避逐文件写索引的写放大)。
//   - snapshots/YYYY-MM-DD.jsonl: 每次 sync 追加一行摄入记录(日级快照留存时序,
//     变更检测的审计依据)。
//   - meta/<pack>/<path>: 元数据层平文件(schema + 业务语义 + 已验证问答),
//     agent 先读元数据防逐表探索(规格书模块③约束)。
//   - 容错红线: 所有落盘失败不阻断内存状态;坏 index 按空索引启动
//     (与 task-queue/message-gateway/draft-gate 同级容错)。
//   - 路径安全: path 拒绝绝对路径/反斜杠/.. 逃逸段(manifest 是外部输入,系统边界必验)。

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface DatastoreFileEntry {
  /** sha256 hex(内容寻址键) */
  hash: string
  /** 毫秒时间戳 */
  at: number
}

export interface DatastorePackIndex {
  version?: string
  files: Record<string, DatastoreFileEntry>
  meta: Record<string, DatastoreFileEntry>
}

export interface DatastoreIndex {
  packs: Record<string, DatastorePackIndex>
}

export interface SnapshotRecord {
  at: number
  pack: string
  version: string
  changed: string[]
  failed: Array<{ path: string; reason: string }>
}

export interface Datastore {
  /** 内容寻址存在性 */
  has(hash: string): boolean
  /** 写入原始文件(内容寻址,幂等) */
  put(hash: string, data: Uint8Array): void
  /** 读取原始文件;不存在返回 undefined */
  get(hash: string): Buffer | undefined
  /** 启动回读 index.json(坏文件按空索引,不阻断启动) */
  loadIndex(): void
  /** 查询包内文件条目 */
  lookupFile(pack: string, path: string): DatastoreFileEntry | undefined
  /** 查询包 meta 条目 */
  lookupMeta(pack: string, path: string): DatastoreFileEntry | undefined
  /** 记录包文件条目(内存;收尾 saveIndex 落盘) */
  recordFile(pack: string, path: string, entry: DatastoreFileEntry): void
  /** 记录包 meta 条目(内存;收尾 saveIndex 落盘) */
  recordMeta(pack: string, path: string, entry: DatastoreFileEntry): void
  /** 记录包版本(内存;收尾 saveIndex 落盘) */
  setPackVersion(pack: string, version: string): void
  /** 当前包版本(回读/记录后可查) */
  packVersion(pack: string): string | undefined
  /** 收尾重建写入 index.json 一次 */
  saveIndex(): void
  /** 快照追加(日级 jsonl,append-only) */
  appendSnapshot(record: SnapshotRecord): void
  /** 写 meta 平文件 */
  writeMeta(pack: string, path: string, data: Uint8Array): void
  /** 列出该包文件条目 path 列表(index 为权威,重启可列) */
  listFiles(pack: string): string[]
  /** 列出该包 meta 条目 path 列表(index 为权威,重启可列) */
  listMeta(pack: string): string[]
  /** 读 meta 平文件;不存在抛错,超 maxBytes 抛错 */
  readMeta(pack: string, path: string, maxBytes: number): Buffer
}

/** path 安全校验:拒绝绝对路径/反斜杠/空段/./.. 逃逸段 */
function safePath(path: string): string {
  if (path.length === 0 || path.startsWith('/') || path.includes('\\')) {
    throw new Error(`非法数据路径:${path}`)
  }
  const parts = path.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..')) {
    throw new Error(`非法数据路径:${path}`)
  }
  return parts.join('/')
}

/** hash 校验:sha256 hex(64 位小写十六进制) */
function safeHash(hash: string): string {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error(`非法 hash:${hash}`)
  return hash
}

function todayStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function createDatastore(stateDir: string): Datastore {
  const root = join(stateDir, 'datastore').replaceAll('\\', '/')
  const rawsDir = join(root, 'raws')
  const snapshotsDir = join(root, 'snapshots')
  const metaDir = join(root, 'meta')
  const indexFile = join(root, 'index.json')

  const index: DatastoreIndex = { packs: {} }

  function packOf(pack: string): DatastorePackIndex {
    let p = index.packs[pack]
    if (!p) {
      p = { files: {}, meta: {} }
      index.packs[pack] = p
    }
    return p
  }

  function has(hash: string): boolean {
    const h = safeHash(hash)
    return existsSync(join(rawsDir, h.slice(0, 2), h))
  }

  function put(hash: string, data: Uint8Array): void {
    const h = safeHash(hash)
    const file = join(rawsDir, h.slice(0, 2), h)
    if (existsSync(file)) return // 内容寻址幂等
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, data)
    } catch {
      // 落盘失败不阻断内存状态(与既有模块同级容错)
    }
  }

  function get(hash: string): Buffer | undefined {
    const h = safeHash(hash)
    try {
      return readFileSync(join(rawsDir, h.slice(0, 2), h))
    } catch {
      return undefined
    }
  }

  function loadIndex(): void {
    if (!existsSync(indexFile)) return
    try {
      const parsed = JSON.parse(readFileSync(indexFile, 'utf8')) as DatastoreIndex
      if (parsed && typeof parsed === 'object' && parsed.packs && typeof parsed.packs === 'object') {
        for (const [pack, p] of Object.entries(parsed.packs)) {
          if (p && typeof p === 'object') {
            index.packs[pack] = {
              ...(typeof p.version === 'string' ? { version: p.version } : {}),
              files: p.files && typeof p.files === 'object' ? p.files : {},
              meta: p.meta && typeof p.meta === 'object' ? p.meta : {},
            }
          }
        }
      }
    } catch {
      // 坏 index 按空索引启动(不阻断)
    }
  }

  function lookupFile(pack: string, path: string): DatastoreFileEntry | undefined {
    return index.packs[pack]?.files[safePath(path)]
  }

  function lookupMeta(pack: string, path: string): DatastoreFileEntry | undefined {
    return index.packs[pack]?.meta[safePath(path)]
  }

  function recordFile(pack: string, path: string, entry: DatastoreFileEntry): void {
    packOf(pack).files[safePath(path)] = { hash: safeHash(entry.hash), at: entry.at }
  }

  function recordMeta(pack: string, path: string, entry: DatastoreFileEntry): void {
    packOf(pack).meta[safePath(path)] = { hash: safeHash(entry.hash), at: entry.at }
  }

  function setPackVersion(pack: string, version: string): void {
    packOf(pack).version = version
  }

  function packVersion(pack: string): string | undefined {
    return index.packs[pack]?.version
  }

  function saveIndex(): void {
    try {
      mkdirSync(root, { recursive: true })
      writeFileSync(indexFile, JSON.stringify(index), 'utf8')
    } catch {
      // 落盘失败不阻断内存状态
    }
  }

  function appendSnapshot(record: SnapshotRecord): void {
    try {
      mkdirSync(snapshotsDir, { recursive: true })
      appendFileSync(join(snapshotsDir, `${todayStr()}.jsonl`), `${JSON.stringify(record)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断主流程
    }
  }

  function writeMeta(pack: string, path: string, data: Uint8Array): void {
    const p = safePath(path)
    const file = join(metaDir, pack, ...p.split('/'))
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, data)
    } catch {
      // 落盘失败不阻断内存状态
    }
  }

  function listFiles(pack: string): string[] {
    const p = index.packs[pack]
    return p ? Object.keys(p.files).sort() : []
  }

  function listMeta(pack: string): string[] {
    const p = index.packs[pack]
    return p ? Object.keys(p.meta).sort() : []
  }

  function readMeta(pack: string, path: string, maxBytes: number): Buffer {
    const p = safePath(path)
    const file = join(metaDir, pack, ...p.split('/'))
    let buf: Buffer
    try {
      buf = readFileSync(file)
    } catch {
      throw new Error(`meta 不存在:${pack}/${p}`)
    }
    if (buf.byteLength > maxBytes) {
      throw new Error(`meta 超限:${buf.byteLength} > ${maxBytes} 字节(${pack}/${p})`)
    }
    return buf
  }

  loadIndex()

  return {
    has,
    put,
    get,
    loadIndex,
    lookupFile,
    lookupMeta,
    recordFile,
    recordMeta,
    setPackVersion,
    packVersion,
    saveIndex,
    appendSnapshot,
    writeMeta,
    listFiles,
    listMeta,
    readMeta,
  }
}

/** 仅供测试/工具读取快照目录行数(非运行时主链路) */
export function snapshotLines(stateDir: string): number {
  const dir = join(stateDir, 'datastore', 'snapshots').replaceAll('\\', '/')
  if (!existsSync(dir)) return 0
  let total = 0
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.jsonl')) continue
    total += readFileSync(join(dir, f), 'utf8').split('\n').filter((l) => l.trim().length > 0).length
  }
  return total
}
