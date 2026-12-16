// test/selftest-package-manager.ts — P0-③ 分发核心自测（spec 解析 + 本地源安装 + 账本 list/uninstall + npm/git 未接安装器诚实报错）
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PackageManager, parsePackageSpec } from '../kernel/core/package-manager.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // 1. spec 解析（npm / git / local / 裸路径）
  const npm = parsePackageSpec('npm:lodash@4.17.21')
  ok(npm.source === 'npm' && npm.name === 'lodash' && npm.version === '4.17.21', 'npm:name@ver 解析')
  const git = parsePackageSpec('git:https://github.com/x/y.git#main')
  ok(git.source === 'git' && git.name === 'y' && git.version === 'main', 'git:url#ref 解析')
  const local = parsePackageSpec('local:C:/tmp/pkg')
  ok(local.source === 'local' && local.name === 'pkg', 'local:path 解析')
  ok(parsePackageSpec('/tmp/pkg2').source === 'local', '裸路径按 local 解析')
  let threw = false
  try {
    parsePackageSpec('')
  } catch {
    threw = true
  }
  ok(threw, '空规格应报错')

  // 2. local 安装：复制 + 读 package.json 的 name/version
  const root = mkdtempSync(join(tmpdir(), 'pkgmgr-'))
  const src = join(root, 'src-pkg')
  mkdirSync(src, { recursive: true })
  writeFileSync(join(src, 'package.json'), JSON.stringify({ name: 'demo', version: '1.2.3' }))
  writeFileSync(join(src, 'index.js'), 'x')
  const pm = new PackageManager({ installRoot: join(root, 'installed') })
  const rec = pm.installLocal(parsePackageSpec(`local:${src}`))
  ok(rec.name === 'demo' && rec.version === '1.2.3', 'local 安装应读 package.json 的 name/version')
  ok(readFileSync(join(rec.dir, 'index.js'), 'utf8') === 'x', 'local 安装应复制文件')

  // 3. 重复安装同版本报错
  let dup = false
  try {
    pm.installLocal(parsePackageSpec(`local:${src}`))
  } catch {
    dup = true
  }
  ok(dup, '重复安装同版本应报错（先卸载）')

  // 4. list + 持久化账本
  const pm2 = new PackageManager({ installRoot: join(root, 'installed') })
  ok(pm2.list().length === 1, '账本应持久化（重开可读 1 个包）')

  // 5. uninstall
  ok(pm.uninstall('demo', '1.2.3'), 'uninstall 应返回 true')
  ok(pm.list().length === 0, 'uninstall 后 list 应为空')

  // 6. npm/git 未接安装器 → 诚实报错
  await pm.install('npm:lodash@4.17.21').then(
    () => ok(false, 'npm 未接安装器应报错'),
    (e: Error) => ok(e.message.includes('安装器'), 'npm 未接安装器应报错'),
  )

  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-package-manager: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
