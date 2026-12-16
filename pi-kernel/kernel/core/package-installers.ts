// kernel/core/package-installers.ts — npm/git 真实安装器(P0 v2 深挖:接 PackageManager.runner 协议)。
// 设计:
//   npm 源 —— spec.url 为已存在目录时 `npm pack <dir>`(离线夹具/本地包);否则 `npm pack <name>[@version]`(真源联网)。
//             随后 tar 解包到 target(strip-components=1 剥掉 package/ 前缀)。
//   git 源 —— `git clone --depth 1 [--branch ref] <url> <target>`(本地路径与远端 URL 皆可)。
// 执行纪律:一律 execFile(node/npm-cli.js、git、tar 的 argv 数组),**不走 shell 字符串拼接**(零注入面);
//           Windows 不经 .cmd(Node 对 .bat/.cmd 无 shell 拒启),npm 经本机 node + npm-cli.js 直跑。
// 失败语义:非零退出即抛错(带 stderr 尾部),不静默;安装目录残留由调用方(uninstall/重装前置检查)兜底。

import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import type { PackageSpec } from './package-manager.ts'

const execFileAsync = promisify(execFile)

async function run(argv: string[], label: string): Promise<void> {
  try {
    await execFileAsync(argv[0]!, argv.slice(1), { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  } catch (error) {
    const err = error as { stderr?: string; message?: string; code?: unknown }
    const tail = (err.stderr ?? err.message ?? '').split('\n').filter(Boolean).slice(-6).join('\n')
    throw new Error(`${label} 失败(code=${String(err.code)}):\n${tail}`)
  }
}

/** node + npm-cli.js 直跑 npm(Windows 无 shell、无 .cmd) */
function npmCliJs(): string {
  // 优先级:process.execPath 同目录 node_modules/npm(Windows 官方装法)→ POSIX 常见路径
  const execDir = dirname2(process.execPath)
  const winCandidate = join(execDir, 'node_modules', 'npm', 'bin', 'npm-cli.js')
  if (existsSync(winCandidate)) return winCandidate
  const posixCandidate = '/usr/lib/node_modules/npm/bin/npm-cli.js'
  if (existsSync(posixCandidate)) return posixCandidate
  throw new Error('未找到 npm-cli.js(请确认 node 官方发行版自带 npm)')
}

function dirname2(p: string): string {
  const i = p.replaceAll('\\', '/').lastIndexOf('/')
  return i > 0 ? p.slice(0, i) : '.'
}

/** PATH 上可执行文件探测(tar 在 Windows System32 与 POSIX 皆常态存在) */
function resolveOnPath(exe: string): string {
  const paths = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  for (const dir of paths) {
    for (const ext of process.platform === 'win32' ? ['.exe', '.cmd', ''] : ['']) {
      const p = join(dir, exe + ext)
      try {
        if (existsSync(p) && statSync(p).isFile()) return p
      } catch {
        /* 探测失败继续 */
      }
    }
  }
  return exe // 交给 execFile 报 ENOENT,诚实失败
}

/** npm 源安装:pack → tar 解包 → target(target 目录必须先建,否则 tar -C 失败) */
export async function npmInstall(spec: PackageSpec, target: string): Promise<void> {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const stage = mkdtempSync(join(tmpdir(), 'ar-pkg-'))
  mkdirSync(target, { recursive: true })
  try {
    const isDir = existsSync(spec.url) && statSync(spec.url).isDirectory()
    const packRef = isDir ? spec.url : spec.version ? `${spec.url}@${spec.version}` : spec.url
    await run([process.execPath, npmCliJs(), 'pack', packRef, '--pack-destination', stage, '--ignore-scripts'], `npm pack ${packRef}`)
    const tarball = readdirSync(stage).find((f) => f.endsWith('.tgz'))
    if (!tarball) throw new Error(`npm pack 未产出 tarball(stage=${stage})`)
    await run([resolveOnPath('tar'), '-xzf', join(stage, tarball), '-C', target, '--strip-components', '1'], `tar -xzf ${tarball}`)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

/** git 源安装:clone --depth 1(+ 可选 --branch ref)→ target */
export async function gitClone(spec: PackageSpec, target: string): Promise<void> {
  const argv = [resolveOnPath('git'), 'clone', '--depth', '1']
  if (spec.version) argv.push('--branch', spec.version)
  argv.push(spec.url, target)
  await run(argv, `git clone ${spec.url}`)
}

/** 真实安装器组(接 PackageManagerOptions.runner / package-manager-native opts.runner) */
export const realInstallers = {
  npmInstall,
  gitClone,
}
