// test/selftest-license-native.ts — 授权体系自测（发 key/验签/激活持久化/过期/篡改拒绝/has 查询/重开回读）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeLicense, signLicense } from '../durable/license-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

const SECRET = 'test-secret- ONLY-FOR-SELFTEST'

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'license-native-'))
  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  const lic = createNativeLicense(app.harness, { secret: SECRET })

  // 1. 卖方发 key → 买方激活
  const key = signLicense({ product: 'buyer-pool-pro', plan: 'pro', seats: 3 }, SECRET)
  const rec = await lic.activate(key)
  ok(rec.product === 'buyer-pool-pro' && rec.plan === 'pro', '激活应记录产品与档位')
  ok(await lic.has('buyer-pool-pro'), 'has 应为 true')

  // 2. 过期 key:激活即拒
  const expired = signLicense({ product: 'old-pack', plan: 'trial', exp: '2020-01-01T00:00:00Z' }, SECRET)
  await lic.activate(expired).then(
    () => ok(false, '过期 key 应拒绝激活'),
    (e: Error) => ok(e.message.includes('已过期'), '过期 key 应拒绝激活'),
  )

  // 3. 篡改 key:验签失败
  const tampered = key.slice(0, -4) + 'AAAA'
  await lic.activate(tampered).then(
    () => ok(false, '篡改 key 应拒绝'),
    (e: Error) => ok(e.message.includes('验签失败'), '篡改 key 应验签失败'),
  )

  // 4. 错误 secret 签的 key:另一生态拒之门外
  const foreign = signLicense({ product: 'foreign-pack', plan: 'pro' }, 'other-secret')
  await lic.activate(foreign).then(
    () => ok(false, '异 secret key 应拒绝'),
    (e: Error) => ok(e.message.includes('验签失败'), '异 secret key 应验签失败'),
  )

  // 5. 无 secret 环境:激活拒绝(提示配 LICENSE_SECRET)
  const noSecret = createNativeLicense(app.harness, {})
  await noSecret.activate(key).then(
    () => ok(false, '无 secret 应拒绝激活'),
    (e: Error) => ok(e.message.includes('LICENSE_SECRET'), '无 secret 应提示配置'),
  )

  // 6. deactivate
  ok(await lic.deactivate('buyer-pool-pro') === true, 'deactivate 应成功')
  ok((await lic.has('buyer-pool-pro')) === false, 'deactivate 后 has 为 false')

  // 7. 重新激活 + 持久化:重开回读
  await lic.activate(key)
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const lic2 = createNativeLicense(app2.harness, { secret: SECRET })
  ok(await lic2.has('buyer-pool-pro'), '重开应回读激活(defineDoc)')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-license-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
