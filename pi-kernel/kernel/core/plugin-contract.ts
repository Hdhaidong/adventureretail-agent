// kernel/core/plugin-contract.ts — P0-① 扩展契约（对标 chord contract.ts）：声明式 facet 契约 + 版本化指纹 + 兼容检查。
// 契约 = 「我提供哪些 facet + 我依赖哪些 facet + 版本」；指纹 = 契约稳定序列化的 sha256 截断，
// 用于重载时检测漂移。零业务：facet 名是自由字符串，本层不解释语义。

import { createHash } from 'node:crypto'

export interface FacetContract {
  name: string
  version: string
  /** 本插件对外提供的 facet 名（能力面） */
  provides: string[]
  /** 本插件依赖的外部 facet 名（依赖面，缺省空） */
  requires?: string[]
}

export function fingerprint(contract: FacetContract): string {
  const canon = JSON.stringify([
    contract.name,
    contract.version,
    [...contract.provides].sort(),
    [...(contract.requires ?? [])].sort(),
  ])
  return createHash('sha256').update(canon).digest('hex').slice(0, 16)
}

export interface CompatCheck {
  ok: boolean
  reason?: string
}

/** 重载兼容门：新版本必须仍提供旧版本对外提供的全部 facet（否则依赖方 bind 会断）。版本号变化本身不算不兼容。 */
export function checkCompatible(prev: FacetContract, next: FacetContract): CompatCheck {
  if (prev.name !== next.name) return { ok: false, reason: `插件名不一致:${prev.name} → ${next.name}` }
  const nextSet = new Set(next.provides)
  const dropped = prev.provides.filter((facet) => !nextSet.has(facet))
  if (dropped.length > 0) return { ok: false, reason: `丢失对外 facet:${dropped.join(',')}` }
  return { ok: true }
}
