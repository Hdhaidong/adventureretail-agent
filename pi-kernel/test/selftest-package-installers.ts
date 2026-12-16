// test/selftest-package-installers.ts — npm/git 真实安装器自测(全离线:npm pack 目录 + 本地 git 仓)。
// npm:spec.url 指向目录时 npm pack <dir>(真 npm CLI + 真 tar 解包,无网络)。
// git:本地 git init 仓作源,git clone --depth 1(真 git CLI)。
// 沙箱边界:受限环境禁「子进程管道 spawn」(EPERM,DSH 文档边界)——真实执行断言显式跳过并计数,
//           不冒充通过;无沙箱环境(npm test 正常终端)全量实测。协议/门面非 spawn 断言始终运行。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { parsePackageSpec, PackageManager } from '../kernel/core/package-manager.ts'
import { npmInstall, gitClone, realInstallers } from '../kernel/core/package-installers.ts'

let passed = 0
let skipped = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

/** EPERM(沙箱禁子进程管道 spawn)→ 诚实跳过;其余错误照常抛出 */
function isSandboxEperm(error: unknown): boolean {
  return String((error as Error).message ?? error).includes('EPERM')
}

function git(args: string[], cwd: string): void {
  execFileSync('git', [...args], { cwd, stdio: 'ignore' })
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'pkg-installers-'))
  try {
    // ── 夹具:npm 包目录 ──
    const fixturePkg = join(dir, 'fixture-pkg')
    mkdirSync(fixturePkg, { recursive: true })
    writeFileSync(join(fixturePkg, 'package.json'), JSON.stringify({ name: 'ar-fixture-pkg', version: '9.9.9', description: 'selftest fixture' }), 'utf8')
    writeFileSync(join(fixturePkg, 'README.md'), 'fixture', 'utf8')

    // ── 协议断言(无 spawn,必跑)──
    const npmSpecParsed = parsePackageSpec('npm:ar-fixture-pkg@9.9.9')
    ok(npmSpecParsed.source === 'npm' && npmSpecParsed.version === '9.9.9', 'npm spec 解析')
    const gitSpecParsed = parsePackageSpec(`git:${fixturePkg.replaceAll('\\', '/')}#main`)
    ok(gitSpecParsed.source === 'git' && gitSpecParsed.version === 'main', 'git spec 解析(含 #ref)')

    // ── 夹具:本地 git 仓(execFileSync 经管道 spawn,受限环境可能 EPERM → git 段整体跳过)──
    let repoUrl: string | null = null
    try {
      const fixtureRepo = join(dir, 'fixture-repo')
      mkdirSync(fixtureRepo, { recursive: true })
      git(['init', '-b', 'main'], fixtureRepo)
      writeFileSync(join(fixtureRepo, 'kernel-pack.md'), '# fixture pack\n', 'utf8')
      git(['add', '.'], fixtureRepo)
      git(['-c', 'user.name=ar', '-c', 'user.email=ar@local', 'commit', '-m', 'init'], fixtureRepo)
      repoUrl = fixtureRepo.replaceAll('\\', '/')
    } catch (error) {
      if (isSandboxEperm(error)) {
        skipped++
        console.log(`[跳过] git 夹具创建(沙箱边界):${(error as Error).message.split('\n')[0]}`)
      } else {
        throw error
      }
    }

    // ① npm 真实安装器(pack → tar 解包;EPERM 沙箱跳过)
    try {
      const npmSpec = { ...npmSpecParsed, url: fixturePkg.replaceAll('\\', '/') }
      const npmTarget = join(dir, 'out', 'ar-fixture-pkg', '9.9.9')
      await npmInstall(npmSpec, npmTarget)
      ok(existsSync(join(npmTarget, 'package.json')), 'npm 安装:package.json 落地')
      ok(existsSync(join(npmTarget, 'README.md')), 'npm 安装:附带文件落地')
      const pkgJson = JSON.parse(readFileSync(join(npmTarget, 'package.json'), 'utf8')) as { version?: string }
      ok(pkgJson.version === '9.9.9', 'npm 安装:版本读取一致')
    } catch (error) {
      if (isSandboxEperm(error)) {
        skipped++
        console.log(`[跳过] npm 真实执行(沙箱边界):${(error as Error).message.split('\n')[0]}`)
      } else {
        throw error
      }
    }

    // ② git 真实安装器(clone --depth 1;EPERM 沙箱跳过)
    if (repoUrl === null) {
      skipped += 2
      console.log('[跳过] git clone 断言 ×2(夹具未建成)')
    } else try {
      const gitSpec = parsePackageSpec(`git:${repoUrl}`)
      const gitTarget = join(dir, 'out', 'fixture-repo', 'latest')
      await gitClone(gitSpec, gitTarget)
      ok(existsSync(join(gitTarget, 'kernel-pack.md')), 'git 安装:文件落地')
      ok(existsSync(join(gitTarget, '.git')), 'git 安装:.git 保留(可溯源)')

      // ③ 带 ref clone:main 分支
      const gitSpecRef = parsePackageSpec(`git:${repoUrl}#main`)
      const gitTargetRef = join(dir, 'out', 'fixture-repo', 'main')
      await gitClone(gitSpecRef, gitTargetRef)
      ok(existsSync(join(gitTargetRef, 'kernel-pack.md')), 'git 安装:#ref 命中分支')
    } catch (error) {
      if (isSandboxEperm(error)) {
        skipped++
        console.log(`[跳过] git 真实执行(沙箱边界):${(error as Error).message.split('\n')[0]}`)
      } else {
        throw error
      }
    }

    // ④ PackageManager 门面 + runner 接线(EPERM 沙箱跳过)
    if (repoUrl === null) {
      skipped++
      console.log('[跳过] 门面真实安装(夹具未建成)')
    } else try {
      const root = join(dir, 'managed-root')
      const pm = new PackageManager({ installRoot: root, runner: realInstallers })
      const rec = await pm.install(`git:${repoUrl}`)
      ok(rec.source === 'git' && existsSync(rec.dir), '门面:git 源安装入账')
      ok(pm.list().some((p) => p.name === rec.name && p.version === rec.version), '门面:list 可见')
      ok(pm.uninstall(rec.name, rec.version) === true, '门面:uninstall 移除')
    } catch (error) {
      if (isSandboxEperm(error)) {
        skipped++
        console.log(`[跳过] 门面真实安装(沙箱边界):${(error as Error).message.split('\n')[0]}`)
      } else {
        throw error
      }
    }

    // ⑤ 未接 runner 时诚实报错(回归保护,无 spawn,必跑)
    const pmNoRunner = new PackageManager({ installRoot: join(dir, 'root2') })
    await assert.rejects(() => pmNoRunner.install('npm:whatever'), /未接安装器/, '无 runner 应诚实报错')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  console.log(`selftest-package-installers: ${passed} 项断言通过,${skipped} 项跳过(环境边界,显式记录)`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
