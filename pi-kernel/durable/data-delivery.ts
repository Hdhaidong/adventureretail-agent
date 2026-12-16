// durable/data-delivery.ts — 数据下达链(dd 系列,SPEC-base-modules-v1 模块③)。
// 设计决策(源自 data agent 竞品调研 + 星轨 ingest-round 形态):
//   - 下达链: 拉 manifest(files+hashes+version) → hash 增量对比(现算,不信任
//     增量声明) → 下载变更文件 → sha256 校验 → 入库 datastore/ → 事件广播。
//   - 增量语义: 本地 index 同 hash 且 raws 命中 → unchanged 跳过(零下载);
//     校验失败单文件进 failed 隔离,不阻断整批(对齐星轨失败隔离)。
//   - 收尾一次: index 重建写入一次 + 日级快照追加(规避逐文件写放大)。
//   - 底座零业务红线: 数据源(source.manifestUrl)与下载器(fetchImpl)全部由
//     宿主注入;缺省空源(无源时 check/sync 报错并列出可用包)。
//   - 写红线: data_sync 写本地仓 → 接入 autonomy writeTools 名单(observe 拦截/
//     draft 审批);data_manifest_check/data_meta_list/data_meta_read 只读。
//   - 串包防护: manifest.pack !== source.pack 直接抛错(防错源污染本地仓)。
//   - onEvent: delivery.check/delivery.sync → 回调(异常不阻断,只记账)→
//     宿主可接 dataBus.publish('data.delivery.<pack>', evt) 广播 SSE。

import { createHash } from 'node:crypto'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import { createDatastore } from './datastore.ts'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

/** manifest 文件条目(或 meta 条目) */
export interface DataFileSpec {
  /** 包内相对路径(拒绝绝对路径/.. 逃逸) */
  path: string
  /** sha256 hex(内容寻址 + 校验) */
  hash: string
  /** 字节数(可选,仅描述用) */
  size?: number
  /** 下载地址覆盖;缺省 baseUrl + path */
  url?: string
}

/** 数据包清单(远端权威) */
export interface DataManifest {
  pack: string
  version: string
  files: DataFileSpec[]
  /** 元数据层条目(schema/业务语义/已验证问答;写 meta/<pack>/<path> 平文件) */
  meta?: DataFileSpec[]
}

/** 数据源注入位(宿主配置真实端点;底座不内置任何源) */
export interface DataSourceConfig {
  pack: string
  manifestUrl: string
  /** 文件下载基址;缺省取 manifestUrl 所在目录 */
  baseUrl?: string
}

export type DataDeliveryEvent =
  | {
      time: number
      kind: 'delivery.check'
      pack: string
      localVersion?: string
      remoteVersion: string
      upToDate: boolean
      changes: string[]
    }
  | {
      time: number
      kind: 'delivery.sync'
      pack: string
      version: string
      changed: string[]
      unchanged: number
      failed: Array<{ path: string; reason: string }>
    }

export interface DataDeliveryCheckResult {
  upToDate: boolean
  localVersion?: string
  remoteVersion: string
  /** 远端 hash ≠ 本地 hash(或本地缺失)的文件路径 */
  changes: string[]
}

export interface DataDeliverySyncResult {
  pack: string
  version: string
  changed: string[]
  unchanged: number
  failed: Array<{ path: string; reason: string }>
}

export interface DataDeliveryOptions {
  stateDir: string
  /** 数据源注入(宿主配置);缺省空源(零业务红线) */
  sources?: DataSourceConfig[]
  /** 测试注入 mock fetch 用 */
  fetchImpl?: typeof fetch
  /** meta 读取尺寸上限(字节),默认 256KB */
  maxMetaBytes?: number
  /** 事件回调(异常不阻断主流程,只记账) */
  onEvent?: (event: DataDeliveryEvent) => void
}

export interface DataDelivery {
  /** 已配置数据源(注入优先,缺省空) */
  sources(): DataSourceConfig[]
  /** 包统计(本地版本/文件数/meta 数;只读投影,面板知识库卡片用) */
  stats(pack: string): { version?: string; files: number; meta: number }
  /** 查新版本:拉 manifest 对比本地版本与文件 hash(只读不下载) */
  check(pack: string): Promise<DataDeliveryCheckResult>
  /** 手动同步:增量下载 → 校验 → 入库(写操作,宿主/UI 或经审批的模型调用) */
  sync(pack: string): Promise<DataDeliverySyncResult>
  /** 全源同步(逐包顺序执行,单包失败记账继续) */
  syncAll(): Promise<DataDeliverySyncResult[]>
  /** 模型工具(data_manifest_check/data_sync/data_meta_list/data_meta_read) */
  readonly extension: Extension
}

// ---------------------------------------------------------------------------
// 主闭包
// ---------------------------------------------------------------------------

function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

function fileUrl(source: DataSourceConfig, file: DataFileSpec): string {
  if (file.url) return file.url
  const base = source.baseUrl ?? source.manifestUrl.slice(0, source.manifestUrl.lastIndexOf('/'))
  return `${base.replace(/\/+$/, '')}/${file.path}`
}

export function createDataDelivery(opts: DataDeliveryOptions): DataDelivery {
  const fetchImpl = opts.fetchImpl ?? fetch
  const maxMetaBytes = opts.maxMetaBytes ?? 256 * 1024
  const sourceList = opts.sources ?? []
  const store = createDatastore(opts.stateDir)

  function notify(event: DataDeliveryEvent): void {
    try {
      opts.onEvent?.(event)
    } catch {
      // 回调失败静默不阻断主流程(与 message-gateway 同级容错)
    }
  }

  function requireSource(pack: string): DataSourceConfig {
    const source = sourceList.find((s) => s.pack === pack)
    if (!source) {
      const available = sourceList.map((s) => s.pack).join(', ')
      throw new Error(`未知数据包:${pack}(已配置:${available.length > 0 ? available : '无'})`)
    }
    return source
  }

  async function fetchManifest(source: DataSourceConfig): Promise<DataManifest> {
    const res = await fetchImpl(source.manifestUrl)
    if (!res.ok) throw new Error(`manifest 拉取失败:HTTP ${res.status}(${source.pack})`)
    let parsed: DataManifest
    try {
      parsed = JSON.parse(await res.text()) as DataManifest
    } catch {
      throw new Error(`manifest 解析失败:非 JSON(${source.pack})`)
    }
    if (parsed?.pack !== source.pack) {
      throw new Error(`manifest 串包:期望 ${source.pack},实际 ${String(parsed?.pack)}`)
    }
    if (typeof parsed.version !== 'string' || !Array.isArray(parsed.files)) {
      throw new Error(`manifest 结构无效:缺 version/files(${source.pack})`)
    }
    return parsed
  }

  async function download(url: string): Promise<Uint8Array> {
    const res = await fetchImpl(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return new Uint8Array(await res.arrayBuffer())
  }

  /** 增量判定:本地 index 有同 hash 且 raws 命中才跳过(hash diff 现算不信任声明) */
  function isLocalCurrent(kind: 'files' | 'meta', pack: string, file: DataFileSpec): boolean {
    const local = kind === 'files' ? store.lookupFile(pack, file.path) : store.lookupMeta(pack, file.path)
    return local?.hash === file.hash && store.has(file.hash)
  }

  async function check(pack: string): Promise<DataDeliveryCheckResult> {
    const source = requireSource(pack)
    const manifest = await fetchManifest(source)
    const localVersion = store.packVersion(pack)
    const changes = manifest.files
      .filter((f) => !isLocalCurrent('files', pack, f))
      .map((f) => f.path)
    const result: DataDeliveryCheckResult = {
      upToDate: localVersion === manifest.version && changes.length === 0,
      ...(localVersion !== undefined ? { localVersion } : {}),
      remoteVersion: manifest.version,
      changes,
    }
    notify({ time: Date.now(), kind: 'delivery.check', pack, ...result })
    return result
  }

  async function sync(pack: string): Promise<DataDeliverySyncResult> {
    const source = requireSource(pack)
    const manifest = await fetchManifest(source)
    const changed: string[] = []
    const failed: Array<{ path: string; reason: string }> = []
    let unchanged = 0
    const now = Date.now()

    // 数据文件:hash 增量 → 下载 → sha256 现算校验 → 入 raws + index
    for (const file of manifest.files) {
      if (isLocalCurrent('files', manifest.pack, file)) {
        unchanged++
        continue
      }
      try {
        const buf = await download(fileUrl(source, file))
        const actual = sha256Hex(buf)
        if (actual !== file.hash) {
          failed.push({ path: file.path, reason: `hash 不匹配:期望 ${file.hash},实际 ${actual}` })
          continue // 失败隔离:单文件不入库,不阻断整批
        }
        store.put(file.hash, buf)
        store.recordFile(manifest.pack, file.path, { hash: file.hash, at: now })
        changed.push(file.path)
      } catch (error) {
        failed.push({ path: file.path, reason: String(error) })
      }
    }
    // 元数据层:同链处理,内容落 meta/<pack>/<path> 平文件(agent 可直读)
    for (const m of manifest.meta ?? []) {
      if (isLocalCurrent('meta', manifest.pack, m)) {
        unchanged++
        continue
      }
      try {
        const buf = await download(fileUrl(source, m))
        const actual = sha256Hex(buf)
        if (actual !== m.hash) {
          failed.push({ path: m.path, reason: `hash 不匹配:期望 ${m.hash},实际 ${actual}` })
          continue
        }
        store.writeMeta(manifest.pack, m.path, buf)
        store.put(m.hash, buf) // 内容寻址留存(meta hash 同入 raws,供增量判定)
        store.recordMeta(manifest.pack, m.path, { hash: m.hash, at: now })
        changed.push(m.path)
      } catch (error) {
        failed.push({ path: m.path, reason: String(error) })
      }
    }

    // 收尾一次:版本推进 + index 重建 + 日级快照
    store.setPackVersion(manifest.pack, manifest.version)
    store.saveIndex()
    store.appendSnapshot({ at: Date.now(), pack: manifest.pack, version: manifest.version, changed, failed })
    const result: DataDeliverySyncResult = { pack: manifest.pack, version: manifest.version, changed, unchanged, failed }
    notify({ time: Date.now(), kind: 'delivery.sync', ...result })
    return result
  }

  async function syncAll(): Promise<DataDeliverySyncResult[]> {
    const results: DataDeliverySyncResult[] = []
    for (const source of sourceList) {
      try {
        results.push(await sync(source.pack))
      } catch {
        // 单包失败跳过继续(全源同步是批处理语义)
      }
    }
    return results
  }

  // -------------------------------------------------------------------------
  // 模型工具(data_sync 写本地仓 → 宿主装配处接入 writeTools 名单)
  // -------------------------------------------------------------------------

  const manifestCheckTool = defineTool({
    name: 'data_manifest_check',
    description: '查询数据包新版本:拉 manifest 对比本地版本与文件 hash,返回是否有更新及变更文件列表(只读,不下载)',
    parameters: Type.Object({
      pack: Type.String({ description: '数据包标识' }),
    }),
    async execute(args) {
      try {
        const r = await check(args.pack)
        const head = r.upToDate
          ? `数据包 ${args.pack} 已是最新(v${r.remoteVersion})`
          : `数据包 ${args.pack} 有新版本:本地 ${r.localVersion ?? '(无)'} → 远端 v${r.remoteVersion},待更新 ${r.changes.length} 个文件`
        const detail = r.changes.length > 0 ? `\n变更文件:\n${r.changes.map((p) => `- ${p}`).join('\n')}` : ''
        return { output: [{ type: 'text', text: head + detail }] }
      } catch (error) {
        return { output: [{ type: 'text', text: `查询失败:${String(error)}` }] }
      }
    },
  })

  const syncTool = defineTool({
    name: 'data_sync',
    description: '同步数据包到本地仓:拉 manifest → hash 增量对比 → 下载变更文件 → sha256 校验 → 入库;完成返回 changed/unchanged/failed 明细(写操作,受自治模式管控)',
    parameters: Type.Object({
      pack: Type.String({ description: '数据包标识' }),
    }),
    async execute(args) {
      try {
        const r = await sync(args.pack)
        const lines = [
          `数据包 ${r.pack} 同步完成(v${r.version}):`,
          `- changed:${r.changed.length}${r.changed.length > 0 ? `(${r.changed.join(', ')})` : ''}`,
          `- unchanged:${r.unchanged}`,
          `- failed:${r.failed.length}${r.failed.length > 0 ? `(${r.failed.map((f) => `${f.path}:${f.reason}`).join('; ')})` : ''}`,
        ]
        return { output: [{ type: 'text', text: lines.join('\n') }] }
      } catch (error) {
        return { output: [{ type: 'text', text: `同步失败:${String(error)}` }] }
      }
    },
  })

  const metaListTool = defineTool({
    name: 'data_meta_list',
    description: '列出数据包的元数据条目(schema/业务语义/问答;先读元数据再探数据,防逐表探索;只读)',
    parameters: Type.Object({
      pack: Type.String({ description: '数据包标识' }),
    }),
    async execute(args) {
      const items = store.listMeta(args.pack)
      if (items.length === 0) {
        return { output: [{ type: 'text', text: `数据包 ${args.pack} 暂无元数据(可能未同步)` }] }
      }
      return { output: [{ type: 'text', text: items.map((p) => `- ${p}`).join('\n') }] }
    },
  })

  const metaReadTool = defineTool({
    name: 'data_meta_read',
    description: '读取数据包的单条元数据内容(只读;超出尺寸上限拒绝)',
    parameters: Type.Object({
      pack: Type.String({ description: '数据包标识' }),
      path: Type.String({ description: '元数据路径(见 data_meta_list)' }),
    }),
    async execute(args) {
      try {
        const buf = store.readMeta(args.pack, args.path, maxMetaBytes)
        return { output: [{ type: 'text', text: buf.toString('utf8') }] }
      } catch (error) {
        return { output: [{ type: 'text', text: `读取失败:${String(error)}` }] }
      }
    },
  })

  const extension = defineExtension({
    name: 'data-delivery',
    tools: [manifestCheckTool, syncTool, metaListTool, metaReadTool],
  })

  /** 包统计:本地 index 只读投影(未同步/未知包返回零值;面板知识库卡片用) */
  function stats(pack: string): { version?: string; files: number; meta: number } {
    const version = store.packVersion(pack)
    return {
      ...(version !== undefined ? { version } : {}),
      files: store.listFiles(pack).length,
      meta: store.listMeta(pack).length,
    }
  }

  return {
    sources: () => sourceList.map((s) => ({ ...s })),
    stats,
    check,
    sync,
    syncAll,
    extension,
  }
}
