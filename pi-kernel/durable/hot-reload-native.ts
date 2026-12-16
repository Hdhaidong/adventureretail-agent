// durable/hot-reload-native.ts — 扩展热加载(官方 pi-durable 原语版,SAW v2 迁移)。
// 纯内存模块(插件契约/指纹/兼容门),无 defineDoc;只把 Host 能力包成 defineExtension + 工具。
// HotHost 复用旧 kernel/core/hot-reload.ts(计算逻辑无需迁移),本模块即 durable 装配面。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import { HotHost, type HotModule, type ReloadResult } from '../kernel/core/hot-reload.ts'
import type { FacetContract } from '../kernel/core/plugin-contract.ts'

export interface NativeHotHostService {
  readonly extension: Extension
  register<T>(name: string, exports: T, contract: FacetContract): void
  get<T>(name: string): T | undefined
  /** 依赖重绑:按 facet 实时解析当前提供方(reload 换槽后自动生效) */
  resolve<T>(facet: string): T | undefined
  dependentsOf(facet: string): string[]
  reload(name: string): Promise<ReloadResult>
  list(): Array<{ name: string; contract: FacetContract; fingerprint: string }>
}

export function createNativeHotHost(opts?: { loader?: (name: string) => Promise<HotModule | null> }): NativeHotHostService {
  const host = new HotHost(opts)

  const reloadTool = defineTool({
    name: 'host_reload',
    description: '热加载一个插件(契约兼容门:新版本不得丢对外 facet)',
    parameters: Type.Object({ name: Type.String() }),
    async execute(args) {
      const result = await host.reload(args.name)
      if (!result.ok) return { output: [{ type: 'text', text: `重载失败:${result.reason}` }] }
      return { output: [{ type: 'text', text: `已重载 ${args.name}@${result.contract?.version}` }] }
    },
  })

  const listTool = defineTool({
    name: 'host_list',
    description: '列出已装配插件(名称/契约/指纹)',
    parameters: Type.Object({}),
    async execute() {
      const rows = host.list()
      const text = rows.length ? rows.map((r) => `- ${r.name}@${r.contract.version} (${r.fingerprint})`).join('\n') : '(无插件)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'hot-reload', tools: [reloadTool, listTool] })

  return {
    extension,
    register: (name, exports, contract) => host.register(name, exports, contract),
    get: (name) => host.get(name),
    resolve: <T>(facet: string) => host.resolve<T>(facet),
    dependentsOf: (facet) => host.dependentsOf(facet),
    reload: (name) => host.reload(name),
    list: () => host.list(),
  }
}

export { HotHost }
export type { FacetContract, HotModule, ReloadResult }
