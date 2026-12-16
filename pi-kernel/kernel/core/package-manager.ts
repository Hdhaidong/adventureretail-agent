// kernel/core/package-manager.ts — P0-③ 分发核心（对标 pi install：npm/git/local 三源 + 版本语义 + managed install root）。
// v1：spec 解析（纯函数）+ 本地源落地（复制进 install root，版本读 package.json）+ 事件账本 + list/uninstall；
//     npm/git 源协议已解析，真实安装动作经 runner 注入（v2 接 bun/npm install / git clone，吃官方生态存量）。
// 红线：零业务 —— 只做「包从哪来、装到哪、记不记」，不解释包内容语义；写操作仅宿主/UI。

import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

export type PackageSource = 'local' | 'git' | 'npm'

export interface PackageSpec {
  source: PackageSource
  name: string
  /** npm@version / git#ref（记在 version 字段以便统一） / local 缺省 */
  version?: string
  url: string
  raw: string
}

const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/

/** 解析包规格（纯函数）：npm:name@ver / git:url#ref / local:path / 裸路径 */
export function parsePackageSpec(raw: string): PackageSpec {
  const s = raw.trim()
  if (!s) throw new Error('包规格不能为空')
  if (s.startsWith('npm:')) {
    const rest = s.slice(4)
    const at = rest.lastIndexOf('@')
    const name = at > 0 ? rest.slice(0, at) : rest
    const version = at > 0 ? rest.slice(at + 1) : undefined
    if (!name || !NAME_RE.test(name)) throw new Error(`npm 包名非法:${raw}`)
    return { source: 'npm', name, version, url: name, raw: s }
  }
  if (s.startsWith('git:')) {
    const rest = s.slice(4)
    const hash = rest.indexOf('#')
    const url = hash >= 0 ? rest.slice(0, hash) : rest
    const version = hash >= 0 ? rest.slice(hash + 1) : undefined
    const name = basename(url.replace(/\.git$/, ''))
    if (!url || !name) throw new Error(`git 地址缺失:${raw}`)
    return { source: 'git', name, version, url, raw: s }
  }
  const path = (s.startsWith('local:') ? s.slice(6) : s).replaceAll('\\', '/')
  if (!path) throw new Error(`本地路径缺失:${raw}`)
  return { source: 'local', name: basename(path), url: path, raw: s }
}

export type InstalledPackage = {
  name: string
  version: string
  source: PackageSource
  spec: string
  dir: string
  installedAt: string
}

export interface PackageManagerOptions {
  installRoot: string
  logger?: (level: 'info' | 'warn' | 'error', message: string) => void
  /** npm/git 源的真实安装器（v2 注入 bun/npm install 与 git clone；不注入则诚实报「未接安装器」） */
  runner?: {
    npmInstall?: (spec: PackageSpec, target: string) => Promise<void> | void
    gitClone?: (spec: PackageSpec, target: string) => Promise<void> | void
  }
}

export class PackageManager {
  private readonly root: string
  private readonly logger: (level: 'info' | 'warn' | 'error', message: string) => void
  private readonly runner?: PackageManagerOptions['runner']

  constructor(opts: PackageManagerOptions) {
    this.root = opts.installRoot.replaceAll('\\', '/')
    this.logger = opts.logger ?? (() => {})
    this.runner = opts.runner
  }

  /** 目标目录：<installRoot>/<name>/<version>（多版本共存） */
  targetOf(spec: PackageSpec, version: string): string {
    return join(this.root, spec.name, version).replaceAll('\\', '/')
  }

  /** 本地源安装（同步）：复制目录进 install root，版本优先读 <dir>/package.json，否则 0.0.0 */
  installLocal(spec: PackageSpec): InstalledPackage {
    const src = spec.url
    if (!existsSync(src)) throw new Error(`本地目录不存在:${src}`)
    const pkgFile = join(src, 'package.json')
    let version = '0.0.0'
    let pkgName = spec.name
    if (existsSync(pkgFile)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgFile, 'utf8')) as { name?: string; version?: string }
        if (pkg.version) version = pkg.version
        if (pkg.name) pkgName = pkg.name
      } catch {
        /* package.json 读失败按缺省 */
      }
    }
    const target = this.targetOf(spec, version)
    if (existsSync(target)) throw new Error(`已安装 ${pkgName}@${version}（target 已存在，先卸载）`)
    mkdirSync(dirname(target), { recursive: true })
    cpSync(src, target, { recursive: true })
    const record: InstalledPackage = {
      name: pkgName,
      version,
      source: 'local',
      spec: spec.raw,
      dir: target,
      installedAt: new Date().toISOString(),
    }
    this.append('package.installed', record)
    return record
  }

  async install(spec: string): Promise<InstalledPackage> {
    const parsed = parsePackageSpec(spec)
    if (parsed.source === 'local') return this.installLocal(parsed)
    const target = this.targetOf(parsed, parsed.version ?? 'latest')
    if (parsed.source === 'npm') {
      if (!this.runner?.npmInstall) throw new Error('npm 源未接安装器（v2 接 bun/npm install）')
      mkdirSync(dirname(target), { recursive: true })
      await this.runner.npmInstall(parsed, target)
    } else {
      if (!this.runner?.gitClone) throw new Error('git 源未接安装器（v2 接 git clone）')
      mkdirSync(dirname(target), { recursive: true })
      await this.runner.gitClone(parsed, target)
    }
    const record: InstalledPackage = {
      name: parsed.name,
      version: parsed.version ?? 'latest',
      source: parsed.source,
      spec: parsed.raw,
      dir: target,
      installedAt: new Date().toISOString(),
    }
    this.append('package.installed', record)
    return record
  }

  list(): InstalledPackage[] {
    const out: InstalledPackage[] = []
    if (!existsSync(this.root)) return out
    for (const line of this.ledgerLines()) {
      try {
        const event = JSON.parse(line) as { kind?: string; record?: InstalledPackage }
        if (event.kind === 'package.installed' && event.record) out.push(event.record)
        if (event.kind === 'package.removed' && event.record) {
          const i = out.findIndex((p) => p.name === event.record!.name && p.version === event.record!.version)
          if (i >= 0) out.splice(i, 1)
        }
      } catch {
        /* 坏行跳过 */
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  }

  uninstall(name: string, version?: string): boolean {
    const found = this.list().filter((p) => p.name === name && (!version || p.version === version))
    if (found.length === 0) return false
    for (const pkg of found) {
      try {
        rmSync(pkg.dir, { recursive: true, force: true })
      } catch {
        /* 目录删失败不阻断账本 */
      }
      this.append('package.removed', pkg)
    }
    return true
  }

  private append(kind: string, record: InstalledPackage): void {
    try {
      mkdirSync(this.root, { recursive: true })
      appendFileSync(join(this.root, 'packages.jsonl'), `${JSON.stringify({ kind, at: new Date().toISOString(), record })}\n`, 'utf8')
    } catch (error) {
      this.logger('warn', `package 账本落盘失败:${String(error)}`)
    }
  }

  private ledgerLines(): string[] {
    const file = join(this.root, 'packages.jsonl')
    if (!existsSync(file)) return []
    return readFileSync(file, 'utf8').split('\n')
  }
}
