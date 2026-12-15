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

  constructor(private readonly opts: HotHostOptions = {}) {}

  register<T>(name: string, exports: T, contract: FacetContract): void {
    this.modules.set(name, { exports, contract, fingerprint: fingerprint(contract) })
    this.opts.onEvent?.('host/registered', { name, contract })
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
    this.opts.onEvent?.('host/reloaded', { name, from: prev.fingerprint, to: fingerprint(next.contract) })
    return { ok: true, contract: next.contract }
  }
}
