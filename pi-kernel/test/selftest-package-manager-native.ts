// test/selftest-package-manager-native.ts — 分发 durable native 自测（defineDoc 账本 + install/list/uninstall + 重开回读）
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativePackageManager } from '../durable/package-manager-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'pkg-native-'))
  const src = join(dir, 'src-pkg')
  mkdirSync(src, { recursive: true })
  writeFileSync(join(src, 'package.json'), JSON.stringify({ name: 'demo', version: '1.2.3' }))
  writeFileSync(join(src, 'index.js'), 'x')

  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  const pm = createNativePackageManager(app.harness, { installRoot: join(dir, 'installed') })

  // 1. install(local)
  const rec = await pm.install(`local:${src}`)
  ok(rec.name === 'demo' && rec.version === '1.2.3', 'install 应读 package.json 的 name/version')
  ok(readFileSync(join(rec.dir, 'index.js'), 'utf8') === 'x', 'install 应复制文件')

  // 2. list
  ok((await pm.list()).length === 1, 'list 应含 1 个包')

  // 3. 持久化：重开回读账本
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const pm2 = createNativePackageManager(app2.harness, { installRoot: join(dir, 'installed') })
  ok((await pm2.list()).length === 1, '重开应回读账本(defineDoc 真相源)')

  // 4. uninstall
  ok(await pm2.uninstall('demo', '1.2.3'), 'uninstall 应返回 true')
  ok((await pm2.list()).length === 0, 'uninstall 后 list 应为空')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-package-manager-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
