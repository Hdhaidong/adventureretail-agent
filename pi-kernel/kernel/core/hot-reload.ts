// kernel/core/hot-reload.ts — P0-① 热加载主机（对标 chord Host.reload + nodeLoader）：
// register 登记已装配插件 → reload 经注入 loader 取新版本 → 契约兼容门 → 兼容才原子换入。
// 静态装配仍可运行（register 即挂载）；热加载是 opt-in（注入 loader 才有重载能力）。
// 零业务：facet 内容、loader 的 import 缓存击穿策略（reload query）由调用方/宿主决定。

import { checkCompatible, fingerprint, type FacetContract } from './plugin-contract.ts'

export interface HotModule<T = unknown> {
  exports: T
  contract: FacetContract
}

export interface HotHostOptions {
  /** 重载加载器：返回该插件的新版本（对标 nodeLoader import 带 reload query）；不注入则 reload 诚实降级 */
  loader?: (name: string) => Promise<HotModule | null>
  onEvent?: (type: string, payload: unknown) => void
}

export interface ReloadResult {
  ok: boolean
  reason?: string
  contract?: FacetContract
}

interface Slot {
  exports: unknown
  contract: FacetContract
  fingerprint: string
}

export class HotHost {
  private readonly modules = new Map<string, Slot>()
  /** facet → 提供方插件名(重绑索引;register/reload 后重建) */
  private readonly facetIndex = new Map<string, string>()

  constructor(private readonly opts: HotHostOptions = {}) {}

  private rebuildIndex(): void {
    this.facetIndex.clear()
    for (const [name, slot] of this.modules) {
      for (const facet of slot.contract.provides) this.facetIndex.set(facet, name)
    }
  }

  register<T>(name: string, exports: T, contract: FacetContract): void {
    this.modules.set(name, { exports, contract, fingerprint: fingerprint(contract) })
    this.rebuildIndex()
    this.opts.onEvent?.('host/registered', { name, contract })
  }

  /** 依赖重绑入口:按 facet 实时解析当前提供方(永不持旧引用;reload 换槽后自动生效) */
  resolve<T>(facet: string): T | undefined {
    const provider = this.facetIndex.get(facet)
    if (!provider) return undefined
    return this.modules.get(provider)?.exports as T | undefined
  }

  /** 依赖某 facet 的插件清单(reload 事件/rebound 审计用) */
  dependentsOf(facet: string): string[] {
    return [...this.modules.entries()]
      .filter(([, slot]) => (slot.contract.requires ?? []).includes(facet))
      .map(([name]) => name)
  }

  get<T>(name: string): T | undefined {
    return this.modules.get(name)?.exports as T | undefined
  }

  contract(name: string): FacetContract | undefined {
    return this.modules.get(name)?.contract
  }

  list(): Array<{ name: string; contract: FacetContract; fingerprint: string }> {
    return [...this.modules.entries()].map(([name, slot]) => ({
      name,
      contract: slot.contract,
      fingerprint: slot.fingerprint,
    }))
  }

  /** 重载：加载新版本 → 契约兼容门 → 兼容才原子换入（失败保留旧版本） */
  async reload(name: string): Promise<ReloadResult> {
    const prev = this.modules.get(name)
    if (!prev) return { ok: false, reason: `未注册插件:${name}` }
    if (!this.opts.loader) return { ok: false, reason: '未注入 loader（热加载不可用）' }
    const next = await this.opts.loader(name)
    if (!next) return { ok: false, reason: `loader 未返回 ${name} 的新版本` }
    const check = checkCompatible(prev.contract, next.contract)
    if (!check.ok) {
      this.opts.onEvent?.('host/reload-rejected', { name, reason: check.reason })
      return { ok: false, reason: check.reason }
    }
    this.modules.set(name, { exports: next.exports, contract: next.contract, fingerprint: fingerprint(next.contract) })
    this.rebuildIndex()
    // 依赖重绑广播:列出本次换槽影响到的 facet 与依赖方(依赖方经 resolve 实时拿到新版本)
    const facets = [...new Set([...prev.contract.provides, ...next.contract.provides])]
    const dependents = [...new Set(facets.flatMap((f) => this.dependentsOf(f)))].filter((d) => d !== name)
    if (facets.length) this.opts.onEvent?.('host/rebound', { name, facets, dependents })
    this.opts.onEvent?.('host/reloaded', { name, from: prev.fingerprint, to: fingerprint(next.contract) })
    return { ok: true, contract: next.contract }
  }
}
