// test/selftest-credentials-native.ts — 凭据模块自测(env 记账/脱敏/opt-in vault/显式授权/账本持久化/account)
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeCredentials, maskSecret, wipeVaultFile, type ResolvedCredential } from '../durable/credentials-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

const TEST_ENV = 'AR_SELFTEST_CRED_KEY'
const SECRET = 'sk-selftest-1234567890abcdef'

/** Windows 下 sqlite 句柄释放有竞态:清理带重试,最终失败仅告警(不假败) */
async function cleanup(path: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    try {
      rmSync(path, { recursive: true, force: true })
      return
    } catch (error) {
      if (i === 4) {
        console.warn(`[warn] 清理未完成(文件锁):${(error as Error).message.split('\n')[0]}`)
        return
      }
      await new Promise((r) => setTimeout(r, 200))
    }
  }
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'credentials-native-'))
  const stateDir = join(dir, 'state')
  process.env[TEST_ENV] = SECRET
  try {
    const app = await createDurableApp({ stateDir })
    const cred = createNativeCredentials(app.harness, { stateDir })

    // ① env 记账:登记 → resolve 脱敏(不含全值)
    await cred.setEnvRef('smtp/default', 'password', TEST_ENV, '自测 SMTP')
    const masked: ResolvedCredential = await cred.resolve('smtp/default')
    ok(masked.configured === true, 'env 已设置,configured=true')
    ok(masked.source === 'env', 'source=env')
    ok(masked.masked !== SECRET && !masked.masked.includes('selftest-1234'), '脱敏值不得泄露主体')
    ok(masked.value === undefined, '默认 resolve 不回全值')
    ok(maskSecret(SECRET).startsWith('sk') && maskSecret(SECRET).endsWith('ef'), 'maskSecret 保留首尾 2 字符')

    // ② reveal 仅显式
    const revealed = await cred.resolve('smtp/default', { reveal: true })
    ok(revealed.value === SECRET, 'reveal=true 才回全值')

    // ③ list 投影脱敏
    const rows = await cred.list()
    ok(rows.length === 1 && rows[0]!.ref === 'smtp/default', 'list 应有 1 条')
    ok(!JSON.stringify(rows).includes(SECRET), 'list 投影零密文')

    // ④ opt-in 本地 vault:值写 vault.json,账本投影零密文
    const fileSecret = 'file-vault-secret-9876'
    await cred.setFileValue('monid/key', 'api-key', fileSecret, '自测 vault')
    const vaultPath = join(stateDir, 'credentials', 'vault.json')
    ok(existsSync(vaultPath), 'vault.json 应落盘')
    ok(readFileSync(vaultPath, 'utf8').includes(fileSecret), 'vault.json 应含真值(显式 opt-in 语义)')
    const fromFile = await cred.resolve('monid/key', { reveal: true })
    ok(fromFile.source === 'file' && fromFile.value === fileSecret, 'file 源 resolve 命中 vault')
    const ledgerText = JSON.stringify(await cred.list())
    ok(!ledgerText.includes(fileSecret), 'list/账本不落 vault 真值')

    // ⑤ 显式授权门:identities 登记后,未登记 agentId 拒绝;命中白名单放行
    await cred.grantIdentity('ops-bot', 'ops-agent', ['smtp/default'])
    let denied = ''
    try {
      await cred.resolve('monid/key', { agentId: 'ops-agent' })
    } catch (error) {
      denied = (error as Error).message
    }
    ok(denied.includes('白名单') || denied.includes('授权'), '越权 ref 应拒绝')
    const allowed = await cred.resolve('smtp/default', { agentId: 'ops-agent' })
    ok(allowed.configured, '白名单内 ref 应放行')
    let unknownAgent = ''
    try {
      await cred.resolve('smtp/default', { agentId: 'stranger' })
    } catch (error) {
      unknownAgent = (error as Error).message
    }
    ok(unknownAgent.includes('identity'), '未登记 agent 应拒绝(显式授权制)')

    // ⑥ 未配置 env 的诚实降级
    await cred.setEnvRef('slack/x', 'token', 'AR_SELFTEST_MISSING_ENV_XYZ')
    const missing = await cred.resolve('slack/x')
    ok(missing.configured === false && missing.masked === '(未配置)', '未配置 env 应诚实降级')
    let revealMissing = ''
    try {
      await cred.resolve('slack/x', { reveal: true })
    } catch (error) {
      revealMissing = (error as Error).message
    }
    ok(revealMissing === '', '未配置 reveal 不应抛错(返回 configured=false)')

    // ⑦ account 登记与关联
    await cred.upsertAccount('acc-1', 'monid', { login: 'ops@ar.local', credentialRef: 'monid/key' })
    const accounts = await cred.accounts()
    ok(accounts.length === 1 && accounts[0]!.provider === 'monid' && accounts[0]!.credentialRef === 'monid/key', 'account 应登记并可关联凭据')

    // ⑧ 持久化:同 stateDir 重开(新 app)后账本仍在
    const app2 = await createDurableApp({ stateDir })
    const cred2 = createNativeCredentials(app2.harness, { stateDir })
    const reopened = await cred2.list()
    ok(reopened.length === 3, `重开应保留 3 条登记(实际 ${reopened.length})`)
    const identities2 = await cred2.identities()
    ok(identities2.length === 1 && identities2[0]!.agentId === 'ops-agent', 'identity 账本持久化')
    await app2.close()

    // ⑨ remove:值与 vault 同清
    ok((await cred.remove('slack/x')) === true, 'remove 应命中')
    ok((await cred.remove('slack/x')) === false, '重复 remove 应 false')

    await app.close()
  } finally {
    wipeVaultFile(stateDir)
    await cleanup(dir)
    delete process.env[TEST_ENV]
  }
  console.log(`selftest-credentials-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
