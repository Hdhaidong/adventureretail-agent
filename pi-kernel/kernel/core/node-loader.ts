// kernel/core/node-loader.ts — P0 v2 深挖:真实 nodeLoader(重载新鲜度)+ facet 依赖重绑。
// 缓存击穿(v2.2.0 定稿,实测口径):把源文件拷到**临时唯一路径**再 jiti.import —— 路径即击穿,
//   对 .ts/.mts/.js/.mjs 一致(jiti moduleCache:false 实测无效;import(url)?query 被 jiti 当路径,均弃用)。
//   约束:热加载插件需为自包含单文件(临时目录脱离原相对 import 语境;与 hot-reload 既有语义一致)。
// 契约来源:模块命名导出 `contract`(FacetContract 形状);缺失时降级用文件名 + 空 provides(诚实标记)。
// 依赖重绑:HotHost.reload 原子换槽后,facet 解析走 resolve(facet) 实时查当前提供方 —— 依赖方不持旧引用。
// 零业务:只管「模块从哪读、缓存怎么破、facet 指到谁」。

import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createJiti } from 'jiti'
import type { FacetContract } from './plugin-contract.ts'
import type { HotModule } from './hot-reload.ts'

export interface NodeLoaderOptions {
  /** 模块文件查找根(按 <root>/<name>.ts|mts|js|mjs 依次探测);name 也可直接传文件路径 */
  root?: string
  onEvent?: (type: string, payload: unknown) => void
}

export interface LoadedModule {
  exports: Record<string, unknown>
  contract: FacetContract
  /** 实际加载的模块路径(击穿副本),审计/排障用 */
  resolvedUrl: string
}

let bustSeq = 0

/** 重载代币(唯一路径组成;审计/去重用) */
export function nextBustToken(): string {
  bustSeq += 1
  return `${Date.now()}-${bustSeq}`
}

/** 候选文件解析:name 可为绝对/相对路径,或 <root>/<name>.(ts|mts|js|mjs) */
export function resolveModulePath(name: string, root?: string): string | null {
  const direct = name.replaceAll('\\', '/')
  const candidates = [direct]
  if (root) {
    for (const ext of ['.ts', '.mts', '.js', '.mjs']) {
      candidates.push(`${root.replaceAll('\\', '/')}/${name}${ext}`)
    }
  }
  for (const c of candidates) {
    if (existsSync(c)) return c
  }
  return null
}

/** 真实 nodeLoader:源 → 唯一路径副本 → jiti.import → 提取 contract → HotModule */
export function createNodeLoader(opts: NodeLoaderOptions = {}): (name: string) => Promise<HotModule | null> {
  const jiti = createJiti(import.meta.url, { interopDefault: true })
  const stageDir = join(tmpdir(), 'ar-hot-reload')
  return async (name: string) => {
    const path = resolveModulePath(name, opts.root)
    if (!path) {
      opts.onEvent?.('loader/not-found', { name })
      return null
    }
    const token = nextBustToken()
    const staged = join(stageDir, `${token}-${basename(path)}`)
    try {
      mkdirSync(stageDir, { recursive: true })
      copyFileSync(path, staged)
      const mod = (await jiti.import(staged)) as Record<string, unknown>
      const contractRaw = mod['contract'] as Partial<FacetContract> | undefined
      const contract: FacetContract = contractRaw
        ? {
            name: contractRaw.name ?? name,
            version: contractRaw.version ?? '0.0.0',
            provides: [...(contractRaw.provides ?? [])],
            ...(contractRaw.requires ? { requires: [...contractRaw.requires] } : {}),
          }
        : { name, version: '0.0.0', provides: [] }
      opts.onEvent?.('loader/loaded', { name, resolvedUrl: staged, token, contract })
      return { exports: mod, contract }
    } catch (error) {
      opts.onEvent?.('loader/error', { name, error: String(error) })
      return null
    } finally {
      // 模块已求值,副本即删(失败留待临时目录自然清理,不阻断)
      try {
        rmSync(staged, { force: true })
      } catch {
        /* best-effort */
      }
    }
  }
}
