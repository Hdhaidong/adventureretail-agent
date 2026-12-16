// durable/artifacts-native.ts — artifacts 模块(补 OpenWork artifacts 集成缺口,对齐「不抄 42 包」三件套之二)。
// 机制层语义:agent 产出物的登记台账 + 内容落盘(<stateDir>/artifacts/) + sha256 完整性 —— 纯机制,零业务。
// 真相源 = defineDoc ar.artifacts.ledger(session 单例);文件本体在 artifacts 目录,Doc 记元数据(路径/sha/字节)。
// 工具面只读:artifacts_list / artifacts_read(截断诚实标注) —— 写仅服务 API(宿主/UI/任务执行器)。
// 路径监狱:name 经 basename 剥除穿越段 + 白名单字符,产物一律落 artifacts 目录内,不解释内容语义。

import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

export type ArtifactRecord = {
  id: string
  name: string
  kind: 'file' | 'text'
  /** 相对 artifacts 目录的文件名(真身在 <stateDir>/artifacts/<file>) */
  file: string
  sha256: string
  bytes: number
  contentType?: string
  producedBy?: string
  taskRef?: string
  createdAt: string
}

type LedgerState = {
  artifacts: ArtifactRecord[]
}

function initialLedger(): LedgerState {
  return { artifacts: [] }
}

export const ArtifactsLedgerDoc = defineDoc<LedgerState>({
  kind: 'ar.artifacts.ledger',
  version: 1,
  scope: 'session',
  initial: initialLedger,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.artifacts.ledger: 无法迁移版本 ${fromVersion}`)
    return value as LedgerState
  },
})

const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/
const READ_TRUNCATE = 8000

function safeName(name: string): string {
  const base = basename(name.trim())
  if (!base || !NAME_RE.test(base)) throw new Error(`artifacts: 产物名非法(仅字母/数字/._-,且禁路径分隔):${name}`)
  return base
}

function sha256Of(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

export interface ArtifactPutOpts {
  contentType?: string
  producedBy?: string
  taskRef?: string
}

export interface NativeArtifactsService {
  readonly extension: Extension
  /** 文本产物:写盘 + 登记,返回记录 */
  putText(name: string, content: string, opts?: ArtifactPutOpts): Promise<ArtifactRecord>
  /** 文件产物:从源路径复制进 artifacts 目录 + 登记 */
  putFile(name: string, sourcePath: string, opts?: ArtifactPutOpts): Promise<ArtifactRecord>
  /** 读取记录(withText=true 时附全文,超 READ_TRUNCATE 截断并诚实标注) */
  get(id: string, opts?: { withText?: boolean }): Promise<(ArtifactRecord & { text?: string; truncated?: boolean }) | null>
  list(): Promise<ArtifactRecord[]>
  /** 完整性校验:重算 sha256 对账(文件被外部改动可发现) */
  verify(id: string): Promise<{ id: string; ok: boolean; reason?: string }>
  remove(id: string): Promise<boolean>
}

export function createNativeArtifacts(harness: Harness, opts: { stateDir: string }): NativeArtifactsService {
  const context: Context = BACKGROUND_CONTEXT
  const dir = join(opts.stateDir.replaceAll('\\', '/'), 'artifacts')

  function mutate<T>(change: (store: LedgerState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(ArtifactsLedgerDoc)
      // JSON 洗白:把 tracker 代理洗成纯数据(structuredClone 对 proxy 抛 DataCloneError,实测弃用)
      return JSON.parse(JSON.stringify(change(doc))) as T
    }, context)
  }

  async function readLedger(): Promise<LedgerState> {
    const snapshot = await harness.snapshot(ArtifactsLedgerDoc, context)
    return snapshot ?? initialLedger()
  }

  function pathOf(file: string): string {
    return join(dir, file)
  }

  async function register(name: string, sourcePath: string | null, text: string | null, putOpts?: ArtifactPutOpts): Promise<ArtifactRecord> {
    const safe = safeName(name)
    mkdirSync(dir, { recursive: true })
    const file = `${randomUUID().slice(0, 8)}-${safe}`
    const target = pathOf(file)
    let buf: Buffer
    if (sourcePath !== null) {
      if (!existsSync(sourcePath)) throw new Error(`artifacts: 源文件不存在:${sourcePath}`)
      copyFileSync(sourcePath, target)
      buf = readFileSync(target)
    } else {
      buf = Buffer.from(text ?? '', 'utf8')
      writeFileSync(target, buf)
    }
    const record: ArtifactRecord = {
      id: randomUUID().slice(0, 12),
      name: safe,
      kind: sourcePath !== null ? 'file' : 'text',
      file,
      sha256: sha256Of(buf),
      bytes: buf.byteLength,
      createdAt: new Date().toISOString(),
      ...(putOpts?.contentType ? { contentType: putOpts.contentType } : {}),
      ...(putOpts?.producedBy ? { producedBy: putOpts.producedBy } : {}),
      ...(putOpts?.taskRef ? { taskRef: putOpts.taskRef } : {}),
    }
    await mutate((store) => {
      store.artifacts.push(record)
      return true
    })
    return record
  }

  async function getRecord(id: string, withText?: boolean): Promise<(ArtifactRecord & { text?: string; truncated?: boolean }) | null> {
    const { artifacts } = await readLedger()
    const record = artifacts.find((a) => a.id === id)
    if (!record) return null
    if (!withText) return { ...record }
    const p = pathOf(record.file)
    if (!existsSync(p)) return { ...record, text: `[丢失] 产物文件不在盘上:${record.file}` }
    const raw = readFileSync(p)
    const text = raw.toString('utf8')
    if (raw.byteLength > READ_TRUNCATE) {
      return { ...record, text: text.slice(0, READ_TRUNCATE), truncated: true }
    }
    return { ...record, text }
  }

  async function listRecords(): Promise<ArtifactRecord[]> {
    return (await readLedger()).artifacts.map((a) => ({ ...a }))
  }

  async function verifyRecord(id: string): Promise<{ id: string; ok: boolean; reason?: string }> {
    const { artifacts } = await readLedger()
    const record = artifacts.find((a) => a.id === id)
    if (!record) return { id, ok: false, reason: `未知产物 ${id}` }
    const p = pathOf(record.file)
    if (!existsSync(p)) return { id, ok: false, reason: '文件不在盘上' }
    const digest = sha256Of(readFileSync(p))
    if (digest !== record.sha256) return { id, ok: false, reason: `sha256 漂移:${record.sha256.slice(0, 8)} → ${digest.slice(0, 8)}` }
    return { id, ok: true }
  }

  async function removeRecord(id: string): Promise<boolean> {
    const { artifacts } = await readLedger()
    const record = artifacts.find((a) => a.id === id)
    if (!record) return false
    const p = pathOf(record.file)
    if (existsSync(p)) {
      try {
        rmSync(p, { force: true })
      } catch {
        /* 删盘失败不阻断台账 */
      }
    }
    await mutate((store) => {
      store.artifacts = store.artifacts.filter((a) => a.id !== id)
      return true
    })
    return true
  }

  const listTool = defineTool({
    name: 'artifacts_list',
    description: '列出产出物台账(name/kind/字节/sha256 前 8 位)',
    parameters: Type.Object({}),
    async execute() {
      const rows = await listRecords()
      const text = rows.length
        ? rows.map((r) => `- ${r.id} ${r.name} (${r.kind}, ${r.bytes}B, sha:${r.sha256.slice(0, 8)}${r.producedBy ? `, by ${r.producedBy}` : ''})`).join('\n')
        : '(无产物)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const readTool = defineTool({
    name: 'artifacts_read',
    description: '读产物全文(>8KB 截断并标注;文本产物为主)',
    parameters: Type.Object({ id: Type.String() }),
    async execute(args) {
      const record = await getRecord(args.id, true)
      if (!record) return { output: [{ type: 'text', text: `[未找到] ${args.id}` }] }
      if (record.text === undefined) return { output: [{ type: 'text', text: `${record.name} (${record.bytes}B, sha:${record.sha256.slice(0, 8)})` }] }
      const suffix = record.truncated ? `\n…[截断:全文 ${record.bytes}B,读 artifacts 目录原文]` : ''
      return { output: [{ type: 'text', text: `${record.name} (sha:${record.sha256.slice(0, 8)})\n${record.text}${suffix}` }] }
    },
  })

  const extension = defineExtension({ name: 'artifacts', tools: [listTool, readTool] })

  return {
    extension,
    putText: (name, content, putOpts) => register(name, null, content, putOpts),
    putFile: (name, sourcePath, putOpts) => register(name, sourcePath, null, putOpts),
    get: (id, getOpts) => getRecord(id, getOpts?.withText),
    list: listRecords,
    verify: verifyRecord,
    remove: removeRecord,
  }
}
