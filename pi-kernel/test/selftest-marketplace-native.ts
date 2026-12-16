// test/selftest-marketplace-native.ts — 插件市场自测（目录/免费直装/付费授权门/审批升级握手/重启回读）
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativePackageManager } from '../durable/package-manager-native.ts'
import { createNativeLicense, signLicense } from '../durable/license-native.ts'
import { createNativeMarketplace, type MarketCatalogEntry } from '../durable/marketplace-native.ts'
import { ApprovalGate } from '../extensions/approval-audit.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

const SECRET = 'market-selftest-secret'

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'market-native-'))
  // 本地包 fixture(两个可 local: 安装的假包)
  for (const name of ['free-pack', 'pro-pack']) {
    const p = join(dir, 'pkgs', name)
    mkdirSync(p, { recursive: true })
    writeFileSync(join(p, 'pack.json'), JSON.stringify({ id: name, name, version: '1.0.0', entries: [] }), 'utf8')
  }
  const catalog: MarketCatalogEntry[] = [
    { id: 'free-pack', name: '免费包', version: '1.0.0', product: '', pkgSpec: `local:${join(dir, 'pkgs', 'free-pack')}`, description: '免费知识包' },
    { id: 'pro-pack', name: '买手池 Pro', version: '1.0.0', product: 'buyer-pool-pro', pkgSpec: `local:${join(dir, 'pkgs', 'pro-pack')}`, description: '付费:买手池挖掘 Pro' },
  ]
  const catalogFile = join(dir, 'market.json')
  writeFileSync(catalogFile, JSON.stringify({ plugins: catalog }), 'utf8')

  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  const pm = createNativePackageManager(app.harness, { installRoot: join(dir, 'install-root') })
  const lic = createNativeLicense(app.harness, { secret: SECRET })
  const gate = new ApprovalGate(() => {}, 'deny')
  gate.require('market_install', { reason: '安装插件需人工确认' })
  gate.setUI({ confirm: async () => true })
  const market = createNativeMarketplace(app.harness, { catalog: { file: catalogFile }, packageManager: pm, license: lic, gate })

  // 1. 目录可见
  ok(market.catalog().length === 2, '市场目录应有 2 件')

  // 2. 免费件:审批两次握手(首次拒+提示 → 原样重试 → active)
  const f1 = await market.install('free-pack').then(
    (r): { denied: boolean; hint: string } => ({ denied: false, hint: '' }),
    (e: Error): { denied: boolean; hint: string } => ({ denied: true, hint: e.message }),
  )
  ok(f1.denied && f1.hint.includes('escalation available'), '免费件首次安装也应过审批握手')
  const f2 = await market.install('free-pack')
  ok(f2.status === 'active', '原样重试后免费件应安装成功')

  // 3. 付费件未授权:blocked-no-license(附购买提示)
  const b = await market.install('pro-pack')
  ok(b.status === 'blocked-no-license', '未授权付费件应 blocked')

  // 4. 激活 license → 安装(此时才首次过审批层:拒+提示 → 原样重试 → active)
  const key = signLicense({ product: 'buyer-pool-pro', plan: 'pro' }, SECRET)
  await lic.activate(key)
  const p1 = await market.install('pro-pack').then(
    (r): { denied: boolean; hint: string } => ({ denied: false, hint: '' }),
    (e: Error): { denied: boolean; hint: string } => ({ denied: true, hint: e.message }),
  )
  ok(p1.denied && p1.hint.includes('escalation available'), '授权后首次安装应过审批握手(授权门先于审批门)')
  const p = await market.install('pro-pack')
  ok(p.status === 'active', '原样重试后付费件应安装成功')

  // 5. 持久化:重开回读
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const pm2 = createNativePackageManager(app2.harness, { installRoot: join(dir, 'install-root') })
  const lic2 = createNativeLicense(app2.harness, { secret: SECRET })
  const market2 = createNativeMarketplace(app2.harness, { catalog: { file: catalogFile }, packageManager: pm2, license: lic2 })
  const hist = await market2.list()
  ok(hist.length === 2 && hist.every((r) => r.status === 'active'), '重开应回读安装状态(defineDoc)')
  await app2.close()

  // 6. 未知插件拒绝
  await market.install('nope').then(
    () => ok(false, '未知插件应拒绝'),
    (e: Error) => ok(e.message.includes('市场无此插件'), '未知插件应拒绝'),
  )

  await app.close()
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {
    /* 清理失败不阻断 */
  }
  console.log(`selftest-marketplace-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
