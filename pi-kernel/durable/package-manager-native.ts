// durable/package-manager-native.ts — 分发(官方 pi-durable 原语版,SAW v2 迁移)。
// 真相源 = defineDoc session 单例(ar.package.ledger,已安装包账本);install/list/uninstall 经 harness 事务读写账本。
// v2.2.0:npm/git 真实安装器接入(kernel/core/package-installers.ts,runner 可注入);装后按 package.json 归一 name/version。

import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'
import { parsePackageSpec, type InstalledPackage, type PackageManagerOptions } from '../kernel/core/package-manager.ts'
import { realInstallers } from '../kernel/core/package-installers.ts'

type LedgerState = {
  packages: InstalledPackage[]
}

function initialLedger(): LedgerState {
  return { packages: [] }
}

export const PackageLedgerDoc = defineDoc<LedgerState>({
  kind: 'ar.package.ledger',
  version: 1,
  scope: 'session',
  initial: initialLedger,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.package.ledger: 无法迁移版本 ${fromVersion}`)
    return value as LedgerState
  },
})

export interface NativePackageManagerService {
  readonly extension: Extension
  install(spec: string): Promise<InstalledPackage>
  list(): Promise<InstalledPackage[]>
  uninstall(name: string, version?: string): Promise<boolean>
}

export function createNativePackageManager(harness: Harness, opts: { installRoot: string; runner?: PackageManagerOptions['runner'] }): NativePackageManagerService {
  const context: Context = BACKGROUND_CONTEXT
  const root = opts.installRoot.replaceAll('\\', '/')

  function mutate<T>(change: (store: LedgerState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(PackageLedgerDoc)
      return change(doc)
    }, context)
  }

  async function readLedger(): Promise<LedgerState> {
    const snapshot = await harness.snapshot(PackageLedgerDoc, context)
    return snapshot ?? initialLedger()
  }

  async function install(spec: string): Promise<InstalledPackage> {
    const parsed = parsePackageSpec(spec)
    if (parsed.source !== 'local') return installRemote(parsed, spec)
    const src = parsed.url
    if (!existsSync(src)) throw new Error(`本地目录不存在:${src}`)
    const pkgFile = join(src, 'package.json')
    let version = '0.0.0'
    let name = parsed.name
    if (existsSync(pkgFile)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgFile, 'utf8')) as { name?: string; version?: string }
        if (pkg.version) version = pkg.version
        if (pkg.name) name = pkg.name
      } catch {
        // package.json 读失败按缺省
      }
    }
    const target = join(root, name, version).replaceAll('\\', '/')
    if (existsSync(target)) throw new Error(`已安装 ${name}@${version}(target 已存在,先卸载)`)
    mkdirSync(dirname(target), { recursive: true })
    cpSync(src, target, { recursive: true })
    const record: InstalledPackage = {
      name,
      version,
      source: 'local',
      spec,
      dir: target,
      installedAt: new Date().toISOString(),
    }
    await mutate((store) => {
      store.packages.push(record)
    })
    return record
  }

  async function list(): Promise<InstalledPackage[]> {
    const ledger = await readLedger()
    return [...ledger.packages].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  }

  async function uninstall(name: string, version?: string): Promise<boolean> {
    const found = (await list()).filter((p) => p.name === name && (!version || p.version === version))
    if (found.length === 0) return false
    for (const pkg of found) {
      try {
        rmSync(pkg.dir, { recursive: true, force: true })
      } catch {
        // 目录删失败不阻断账本
      }
      await mutate((store) => {
        const i = store.packages.findIndex((p) => p.name === pkg.name && p.version === pkg.version)
        if (i >= 0) store.packages.splice(i, 1)
      })
    }
    return true
  }

  /** npm/git 真实安装(v2.2.0):runner 默认 realInstallers;装后读 package.json 归一 name/version */
  async function installRemote(parsed: ReturnType<typeof parsePackageSpec>, spec: string): Promise<InstalledPackage> {
    const runner = opts.runner ?? realInstallers
    const provisional = parsed.version ?? 'latest'
    const provisionalTarget = join(root, parsed.name, provisional).replaceAll('\\', '/')
    if (existsSync(provisionalTarget)) throw new Error(`已安装 ${parsed.name}@${provisional}(target 已存在,先卸载)`)
    mkdirSync(dirname(provisionalTarget), { recursive: true })
    if (parsed.source === 'npm') {
      if (!runner.npmInstall) throw new Error('npm 源未接安装器(注入 runner.npmInstall)')
      await runner.npmInstall(parsed, provisionalTarget)
    } else {
      if (!runner.gitClone) throw new Error('git 源未接安装器(注入 runner.gitClone)')
      await runner.gitClone(parsed, provisionalTarget)
    }
    // 归一:真名/真版以装好的 package.json 为准(目录 pack/git 仓时可能不同于 spec 字面)
    let name = parsed.name
    let version = provisional
    const pkgFile = join(provisionalTarget, 'package.json')
    if (existsSync(pkgFile)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgFile, 'utf8')) as { name?: string; version?: string }
        if (pkg.name) name = pkg.name
        if (pkg.version) version = pkg.version
      } catch {
        // package.json 读失败按 spec 口径
      }
    }
    let target = provisionalTarget
    if (name !== parsed.name || version !== provisional) {
      const finalTarget = join(root, name, version).replaceAll('\\', '/')
      if (existsSync(finalTarget)) throw new Error(`归一目标已存在:${finalTarget}(先卸载)`)
      mkdirSync(dirname(finalTarget), { recursive: true })
      renameSync(provisionalTarget, finalTarget)
      target = finalTarget
    }
    const record: InstalledPackage = {
      name,
      version,
      source: parsed.source,
      spec,
      dir: target,
      installedAt: new Date().toISOString(),
    }
    await mutate((store) => {
      store.packages.push(record)
    })
    return record
  }

  const listTool = defineTool({
    name: 'package_list',
    description: '查看已安装的包(分发:managed install root 账本)',
    parameters: Type.Object({}),
    async execute() {
      const pkgs = await list()
      const text = pkgs.length ? pkgs.map((p) => `- ${p.name}@${p.version} (${p.source})`).join('\n') : '(未安装任何包)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'package-manager', tools: [listTool] })

  return { extension, install, list, uninstall }
}

export { parsePackageSpec }
export type { InstalledPackage }
