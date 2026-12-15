// durable/license-native.ts — 插件授权体系("卖插件"核心:卖方发 key,买方内核离线验 key)。
// 设计:
//   - key 格式: base64url(payload JSON) + '.' + base64url(HMAC-SHA256(payload, secret))——离线可验,无网络依赖;
//     payload = { product, plan, exp?(ISO), seats?(正整数) };
//   - 激活:验签 → 验期 → 记录到 defineDoc(ar.license.state)→ 重启不丢;
//   - 查询:has(product) 供付费插件启用前自查(如 channels/roles 包);status()/list() 工具只读;
//   - 买方只需要 secret(与卖方共享的验签密钥);卖方用 scripts/make-license.ts 发 key。
// 安全边界:HMAC 对称验签——买方内核里含 secret 意味着可自制 key;强对抗场景应升级为非对称(ed25519 公钥验签),
// v1 以对称起步(卖方与买方是同一生态,secret 由装配方注入 env/LICENSE_SECRET)。

import { createHmac, createPrivateKey, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto'
import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

export type LicensePayload = {
  product: string
  plan: string
  /** 过期时间(ISO);缺省永久 */
  exp?: string
  /** 席位数;缺省 1 */
  seats?: number
}

export type LicenseRecord = {
  key: string
  product: string
  plan: string
  exp?: string
  seats?: number
  activatedAt: string
}

type LicenseState = {
  activated: Record<string, LicenseRecord>
}

function initialLicenseState(): LicenseState {
  return { activated: {} }
}

export const LicenseDoc = defineDoc<LicenseState>({
  kind: 'ar.license.state',
  version: 1,
  scope: 'session',
  initial: initialLicenseState,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.license.state: 无法迁移版本 ${fromVersion}`)
    return value as LicenseState
  },
})

function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url')
}

export function signLicense(payload: LicensePayload, secret: string): string {
  const body = b64url(JSON.stringify(payload))
  const sig = createHmac('sha256', secret).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifyLicense(key: string, secret: string): LicensePayload {
  const dot = key.indexOf('.')
  if (dot <= 0) throw new Error('license key 格式错误(缺签名段)')
  const body = key.slice(0, dot)
  const sig = key.slice(dot + 1)
  const expect = createHmac('sha256', secret).update(body).digest('base64url')
  if (sig !== expect) throw new Error('license key 验签失败(签名不匹配)')
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as LicensePayload
  if (!payload.product || !payload.plan) throw new Error('license payload 缺 product/plan')
  if (payload.exp && new Date(payload.exp).getTime() < Date.now()) throw new Error(`license 已过期:${payload.exp}`)
  return payload
}

/** 卖方用 ed25519 私钥签发(强市场形态:私钥不出门,买方只持公钥验签) */
export function signLicenseEd25519(payload: LicensePayload, privateKeyPem: string): string {
  const body = b64url(JSON.stringify(payload))
  const sig = cryptoSign(null, Buffer.from(body), createPrivateKey(privateKeyPem))
  return `${body}.${sig.toString('base64url')}`
}

/** 买方用公钥离线验签(非对称:持公钥无法伪造 key) */
export function verifyLicenseEd25519(key: string, publicKeyPem: string): LicensePayload {
  const dot = key.indexOf('.')
  if (dot <= 0) throw new Error('license key 格式错误(缺签名段)')
  const body = key.slice(0, dot)
  const sig = Buffer.from(key.slice(dot + 1), 'base64url')
  const ok = cryptoVerify(null, Buffer.from(body), createPublicKey(publicKeyPem), sig)
  if (!ok) throw new Error('license key 验签失败(公钥不匹配或签名被篡改)')
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as LicensePayload
  if (!payload.product || !payload.plan) throw new Error('license payload 缺 product/plan')
  if (payload.exp && new Date(payload.exp).getTime() < Date.now()) throw new Error(`license 已过期:${payload.exp}`)
  return payload
}

export interface NativeLicenseService {
  readonly extension: Extension
  activate(key: string): Promise<LicenseRecord>
  deactivate(product: string): Promise<boolean>
  has(product: string): Promise<boolean>
  list(): Promise<LicenseRecord[]>
  status(): Promise<string>
}

export function createNativeLicense(harness: Harness, opts: { secret?: string; publicKey?: string } = {}): NativeLicenseService {
  const context: Context = BACKGROUND_CONTEXT
  const secret = opts.secret ?? process.env.LICENSE_SECRET ?? ''
  const publicKey = opts.publicKey ?? process.env.LICENSE_PUBLIC_KEY ?? ''

  function mutate<T>(change: (store: LicenseState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(LicenseDoc)
      return change(doc)
    }, context)
  }

  async function activate(key: string): Promise<LicenseRecord> {
    if (publicKey) {
      // 市场形态:非对称验签(买方只持公钥)
      var payload = verifyLicenseEd25519(key, publicKey)
    } else if (secret) {
      // 对称形态:生态内共享密钥
      payload = verifyLicense(key, secret)
    } else {
      throw new Error('未配置验签方式(设 LICENSE_PUBLIC_KEY 或 LICENSE_SECRET)')
    }
    return mutate((store) => {
      const record: LicenseRecord = {
        key,
        product: payload.product,
        plan: payload.plan,
        ...(payload.exp ? { exp: payload.exp } : {}),
        ...(payload.seats ? { seats: payload.seats } : {}),
        activatedAt: new Date().toISOString(),
      }
      store.activated[payload.product] = record
      return { ...record }
    })
  }

  async function deactivate(product: string): Promise<boolean> {
    return mutate((store) => {
      if (!store.activated[product]) return false
      delete store.activated[product]
      return true
    })
  }

  async function has(product: string): Promise<boolean> {
    const snapshot = await harness.snapshot(LicenseDoc, context)
    const rec = snapshot?.activated[product]
    if (!rec) return false
    if (rec.exp && new Date(rec.exp).getTime() < Date.now()) return false
    return true
  }

  async function list(): Promise<LicenseRecord[]> {
    const snapshot = await harness.snapshot(LicenseDoc, context)
    return Object.values(snapshot?.activated ?? {}).sort((a, b) => a.product.localeCompare(b.product))
  }

  async function status(): Promise<string> {
    const rows = await list()
    if (rows.length === 0) return '未激活任何付费插件'
    return rows.map((r) => `${r.product}(${r.plan}${r.exp ? `,至 ${r.exp}` : ''})`).join('、')
  }

  const statusTool = defineTool({
    name: 'license_status',
    description: '查看已激活的付费插件授权(只读)',
    parameters: Type.Object({}),
    async execute() {
      return { output: [{ type: 'text', text: await status() }] }
    },
  })

  const extension = defineExtension({ name: 'license', tools: [statusTool] })

  return { extension, activate, deactivate, has, list, status }
}
