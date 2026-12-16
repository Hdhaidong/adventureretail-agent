// durable/marketplace-native.ts — 插件市场连接器("卖插件"闭环:目录 + 授权门 + 安装记账)。
// 串联既有件:package-manager-native(三源分发,v1 local) + license-native(验授权) → 安装状态 defineDoc。
// 语义:
//   - catalog:市场清单(宿主注入,静态数组或 JSON 文件;条目含 pkgSpec 与所需授权 product);
//   - install(id):查授权(需授权且未激活 → blocked-no-license,附购买提示)→ packageManager.install → 记账 active;
//     免费件(product 为空)直接安装;
//   - market_install 是写操作,走审批升级协议;market_list 只读;
//   - v1:安装落 managed installRoot,新包的工具面重启生效(热装走 hot-reload-native,后续接)。

import { existsSync, readFileSync } from 'node:fs'
import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'
import type { NativePackageManagerService } from './package-manager-native.ts'
import type { NativeLicenseService } from './license-native.ts'
import type { ApprovalGate } from '../extensions/approval-audit.ts'

export type MarketCatalogEntry = {
  id: string
  name: string
  version: string
  /** 所需授权产品名;空 = 免费件 */
  product: string
  /** 分发 spec(package-manager 可解析,如 local: 路径) */
  pkgSpec: string
  description?: string
}

export type MarketInstallRecord = {
  id: string
  name: string
  version: string
  pkgSpec: string
  product: string
  status: 'active' | 'blocked-no-license'
  installedAt: string
}

type MarketState = {
  installed: Record<string, MarketInstallRecord>
}

function initialMarketState(): MarketState {
  return { installed: {} }
}

export const MarketplaceDoc = defineDoc<MarketState>({
  kind: 'ar.marketplace.state',
  version: 1,
  scope: 'session',
  initial: initialMarketState,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.marketplace.state: 无法迁移版本 ${fromVersion}`)
    return value as MarketState
  },
})

export interface NativeMarketplaceService {
  readonly extension: Extension
  catalog(): MarketCatalogEntry[]
  install(id: string): Promise<MarketInstallRecord>
  list(): Promise<MarketInstallRecord[]>
}

export function createNativeMarketplace(
  harness: Harness,
  opts: {
    catalog: MarketCatalogEntry[] | { file: string }
    packageManager: NativePackageManagerService
    license?: NativeLicenseService
    gate?: ApprovalGate
  },
): NativeMarketplaceService {
  const context: Context = BACKGROUND_CONTEXT

  function loadCatalog(): MarketCatalogEntry[] {
    if (Array.isArray(opts.catalog)) return opts.catalog
    const file = opts.catalog.file
    if (!existsSync(file)) throw new Error(`市场清单文件不存在:${file}`)
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { plugins?: MarketCatalogEntry[] }
    if (!Array.isArray(parsed.plugins)) throw new Error('市场清单格式错误(缺 plugins 数组)')
    return parsed.plugins
  }

  async function mutate<T>(change: (store: MarketState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(MarketplaceDoc)
      return change(doc)
    }, context)
  }

  async function install(id: string): Promise<MarketInstallRecord> {
    const entry = loadCatalog().find((e) => e.id === id)
    if (!entry) throw new Error(`市场无此插件:${id}`)

    // 授权门:需授权且未激活 → 记账 blocked(附购买提示),不安装
    if (entry.product && opts.license && !(await opts.license.has(entry.product))) {
      const blocked: MarketInstallRecord = {
        id: entry.id,
        name: entry.name,
        version: entry.version,
        pkgSpec: entry.pkgSpec,
        product: entry.product,
        status: 'blocked-no-license',
        installedAt: new Date().toISOString(),
      }
      return mutate((store) => {
        store.installed[entry.id] = blocked
        return { ...blocked }
      })
    }

    // 审批升级协议(market_install 为写操作)
    if (opts.gate) {
      const decision = await opts.gate.checkWithEscalation({ tool: 'market_install', input: { id: entry.id, version: entry.version } })
      if (!decision.approved) {
        throw new Error(`审批拒绝:${decision.reason ?? '安装插件需人工确认'}${decision.escalationHint ? ` ${decision.escalationHint}` : ''}`)
      }
    }

    await opts.packageManager.install(entry.pkgSpec)
    const record: MarketInstallRecord = {
      id: entry.id,
      name: entry.name,
      version: entry.version,
      pkgSpec: entry.pkgSpec,
      product: entry.product,
      status: 'active',
      installedAt: new Date().toISOString(),
    }
    return mutate((store) => {
      store.installed[entry.id] = record
      return { ...record }
    })
  }

  async function list(): Promise<MarketInstallRecord[]> {
    const snapshot = await harness.snapshot(MarketplaceDoc, context)
    return Object.values(snapshot?.installed ?? {}).sort((a, b) => a.id.localeCompare(b.id))
  }

  const listTool = defineTool({
    name: 'market_list',
    description: '查看市场目录与安装状态(只读)',
    parameters: Type.Object({}),
    async execute() {
      const entries = loadCatalog()
      const installed = await list()
      const lines = entries.map((e) => {
        const rec = installed.find((r) => r.id === e.id)
        const tag = rec ? (rec.status === 'active' ? '[已安装]' : '[待授权]') : `[${e.product ? '付费' : '免费'}]`
        return `- ${e.id} v${e.version} ${tag} ${e.description ?? e.name}${e.product ? `(需授权:${e.product})` : ''}`
      })
      return { output: [{ type: 'text', text: lines.join('\n') || '(市场为空)' }] }
    },
  })

  const installTool = defineTool({
    name: 'market_install',
    description: '安装市场插件(写操作,过审批升级协议;需授权件先激活对应 license)',
    parameters: Type.Object({ id: Type.String() }),
    async execute(args) {
      const rec = await install(args.id)
      if (rec.status === 'blocked-no-license') {
        throw new Error(`插件「${rec.id}」需授权(${rec.product}):先购买并激活 license,再安装`)
      }
      return { output: [{ type: 'text', text: `已安装 ${rec.id} v${rec.version}(状态:${rec.status})` }] }
    },
  })

  const extension = defineExtension({ name: 'marketplace', tools: [listTool, installTool] })

  return { extension, catalog: loadCatalog, install, list }
}
