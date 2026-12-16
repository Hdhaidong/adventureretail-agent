// durable/credentials-native.ts — 凭据模块(credentials/identity/account,补 DSH 对照缺口,见 ADR 0003)。
// 安全模型(v2.2.0):
//   默认不落盘 —— 凭据以 envRef 记账,resolve 时读 process.env,值永不进 Doc/JSONL;
//   opt-in 本地 vault —— 显式 setFileValue 才把值写进 <stateDir>/credentials/vault.json(0600 best-effort),
//   Doc 只记 hasFile + 脱敏值,JSONL 会话转录零密文;
//   默认脱敏 —— 读出即 mask(sk-***ab);reveal 仅服务面(宿主/UI),不进工具;
//   显式授权 —— identities 登记后,带 agentId 的 resolve 必须命中 allowedRefs,否则拒绝(宿主/UI 无 agentId 不受限)。
// 工具面只读:credentials_list(脱敏) / credentials_resolve(只脱敏) —— 写仅服务 API(与全仓「写仅宿主/UI」同哲学)。
// 零业务:ref/kind 是自由字符串,本层不解释凭据用途。

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { type Context } from '@earendil-works/chord'
import { defineDoc, defineExtension, defineTool, type Extension, type Harness, type Tx } from '@earendil-works/pi-durable'

export type CredentialKind = 'api-key' | 'token' | 'password' | 'oauth'

export type CredentialEntry = {
  ref: string
  kind: CredentialKind
  /** env 记账:值只存环境变量名,不存值 */
  envRef?: string
  /** 本地 vault 存在标记(真值在 vault.json,Doc 不落密文) */
  hasFile?: boolean
  masked?: string
  note?: string
  updatedAt: string
}

export type IdentityEntry = {
  id: string
  agentId: string
  allowedRefs: string[]
  note?: string
  updatedAt: string
}

export type AccountEntry = {
  id: string
  provider: string
  login?: string
  credentialRef?: string
  status: 'active' | 'disabled'
  updatedAt: string
}

type VaultState = {
  credentials: CredentialEntry[]
  identities: IdentityEntry[]
  accounts: AccountEntry[]
}

function initialVault(): VaultState {
  return { credentials: [], identities: [], accounts: [] }
}

export const CredentialsVaultDoc = defineDoc<VaultState>({
  kind: 'ar.credentials.vault',
  version: 1,
  scope: 'session',
  initial: initialVault,
  checkpointWhen() {
    return true
  },
  migrate(value, fromVersion) {
    if (fromVersion !== 1) throw new Error(`ar.credentials.vault: 无法迁移版本 ${fromVersion}`)
    return value as VaultState
  },
})

/** 脱敏:保留首尾各 2 字符,中间打码;短值全打码 */
export function maskSecret(value: string): string {
  if (!value) return '****'
  if (value.length < 8) return '****'
  return `${value.slice(0, 2)}****${value.slice(-2)}`
}

export interface ResolvedCredential {
  ref: string
  kind: CredentialKind
  source: 'env' | 'file'
  configured: boolean
  masked: string
  /** 仅 reveal=true 且凭据已配置时返回全值;其余场合恒 undefined */
  value?: string
}

export interface NativeCredentialsService {
  readonly extension: Extension
  /** env 记账(默认,零落盘):登记 envRef,值在 resolve 时读环境 */
  setEnvRef(ref: string, kind: CredentialKind, envRef: string, note?: string): Promise<CredentialEntry>
  /** opt-in 本地 vault:值写 vault.json(0600 best-effort),Doc 只记 hasFile + 脱敏 */
  setFileValue(ref: string, kind: CredentialKind, value: string, note?: string): Promise<CredentialEntry>
  remove(ref: string): Promise<boolean>
  /** 解析:默认脱敏;reveal=true 才返回全值;带 agentId 走显式授权门 */
  resolve(ref: string, opts?: { agentId?: string; reveal?: boolean }): Promise<ResolvedCredential>
  /** 脱敏清单(工具/面板投影用) */
  list(): Promise<Array<{ ref: string; kind: CredentialKind; source: 'env' | 'file'; masked: string; note?: string; updatedAt: string }>>
  /** 显式授权:agent → 允许的 ref 白名单 */
  grantIdentity(id: string, agentId: string, allowedRefs: string[], note?: string): Promise<IdentityEntry>
  revokeIdentity(id: string): Promise<boolean>
  identities(): Promise<IdentityEntry[]>
  upsertAccount(id: string, provider: string, opts?: { login?: string; credentialRef?: string; status?: 'active' | 'disabled' }): Promise<AccountEntry>
  removeAccount(id: string): Promise<boolean>
  accounts(): Promise<AccountEntry[]>
}

export function createNativeCredentials(harness: Harness, opts: { stateDir: string }): NativeCredentialsService {
  const context: Context = BACKGROUND_CONTEXT
  const vaultDir = join(opts.stateDir.replaceAll('\\', '/'), 'credentials')
  const vaultFile = join(vaultDir, 'vault.json')

  function mutate<T>(change: (store: VaultState) => T): Promise<T> {
    return harness.commit(async (tx: Tx) => {
      const doc = await tx.doc(CredentialsVaultDoc)
      // JSON 洗白:把 tracker 代理洗成纯数据(structuredClone 对 proxy 抛 DataCloneError,实测弃用)
      return JSON.parse(JSON.stringify(change(doc))) as T
    }, context)
  }

  async function readVault(): Promise<VaultState> {
    const snapshot = await harness.snapshot(CredentialsVaultDoc, context)
    return snapshot ?? initialVault()
  }

  function maskOf(entry: CredentialEntry): string {
    if (entry.masked) return entry.masked
    if (entry.envRef) {
      const v = process.env[entry.envRef]
      return v ? maskSecret(v) : '(未配置)'
    }
    return '(未配置)'
  }

  function readVaultFile(): Record<string, { value: string; kind: CredentialKind; updatedAt: string }> {
    if (!existsSync(vaultFile)) return {}
    try {
      return JSON.parse(readFileSync(vaultFile, 'utf8')) as Record<string, { value: string; kind: CredentialKind; updatedAt: string }>
    } catch {
      return {}
    }
  }

  function writeVaultFile(entries: Record<string, { value: string; kind: CredentialKind; updatedAt: string }>): void {
    mkdirSync(vaultDir, { recursive: true })
    writeFileSync(vaultFile, JSON.stringify(entries, null, 2), 'utf8')
    try {
      chmodSync(vaultFile, 0o600)
    } catch {
      /* Windows 下 chmod 可能无效,best-effort */
    }
  }

  /** 显式授权门:identities 非空且带 agentId 时必须命中;宿主/UI(无 agentId)不受限 */
  async function assertAllowed(ref: string, agentId?: string): Promise<void> {
    if (!agentId) return
    const { identities } = await readVault()
    if (identities.length === 0) return
    const identity = identities.find((i) => i.agentId === agentId)
    if (!identity) throw new Error(`凭据拒绝:${agentId} 未登记 identity(显式授权制)`)
    if (!identity.allowedRefs.includes(ref)) throw new Error(`凭据拒绝:${agentId} 无 ${ref} 的授权(allowedRefs 白名单)`)
  }

  async function resolve(ref: string, resolveOpts?: { agentId?: string; reveal?: boolean }): Promise<ResolvedCredential> {
    await assertAllowed(ref, resolveOpts?.agentId)
    const { credentials } = await readVault()
    const entry = credentials.find((c) => c.ref === ref)
    if (!entry) throw new Error(`未知凭据 ref:${ref}`)
    if (entry.envRef) {
      const value = process.env[entry.envRef]
      return {
        ref,
        kind: entry.kind,
        source: 'env',
        configured: Boolean(value),
        masked: maskOf(entry),
        ...(resolveOpts?.reveal && value ? { value } : {}),
      }
    }
    if (entry.hasFile) {
      const file = readVaultFile()[ref]
      return {
        ref,
        kind: entry.kind,
        source: 'file',
        configured: Boolean(file?.value),
        masked: maskOf(entry),
        ...(resolveOpts?.reveal && file?.value ? { value: file.value } : {}),
      }
    }
    return { ref, kind: entry.kind, source: 'env', configured: false, masked: '(未配置)' }
  }

  async function list(): Promise<Array<{ ref: string; kind: CredentialKind; source: 'env' | 'file'; masked: string; note?: string; updatedAt: string }>> {
    const { credentials } = await readVault()
    return credentials.map((c) => ({
      ref: c.ref,
      kind: c.kind,
      source: c.hasFile ? ('file' as const) : ('env' as const),
      masked: maskOf(c),
      ...(c.note ? { note: c.note } : {}),
      updatedAt: c.updatedAt,
    }))
  }

  const listTool = defineTool({
    name: 'credentials_list',
    description: '列出已登记凭据(默认脱敏,值永不外泄)',
    parameters: Type.Object({}),
    async execute() {
      const rows = await list()
      const text = rows.length
        ? rows.map((r) => `- ${r.ref} (${r.kind}, ${r.source}) ${r.masked}${r.note ? ` — ${r.note}` : ''}`).join('\n')
        : '(无凭据登记)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const resolveTool = defineTool({
    name: 'credentials_resolve',
    description: '解析凭据状态(恒脱敏;全值仅供宿主/UI 服务面 reveal,不进工具面)',
    parameters: Type.Object({
      ref: Type.String(),
      agentId: Type.Optional(Type.String({ description: '调用方 agent 身份;identities 已登记时强制授权门' })),
    }),
    async execute(args) {
      try {
        const r = await resolve(args.ref, args.agentId ? { agentId: args.agentId } : undefined)
        if (!r.configured) return { output: [{ type: 'text', text: `[未配置] ${r.ref}(${r.source} 记账存在,值未设置)` }] }
        return { output: [{ type: 'text', text: `${r.ref} (${r.kind}, ${r.source}) ${r.masked}` }] }
      } catch (error) {
        return { output: [{ type: 'text', text: `[拒绝] ${(error as Error).message}` }] }
      }
    },
  })

  const extension = defineExtension({ name: 'credentials', tools: [listTool, resolveTool] })

  return {
    extension,
    async setEnvRef(ref, kind, envRef, note) {
      if (!ref) throw new Error('凭据 ref 不能为空')
      if (!envRef) throw new Error('envRef 不能为空')
      const entry: CredentialEntry = { ref, kind, envRef, updatedAt: new Date().toISOString(), ...(note ? { note } : {}) }
      await mutate((store) => {
        const i = store.credentials.findIndex((c) => c.ref === ref)
        if (i >= 0) store.credentials[i] = entry
        else store.credentials.push(entry)
        return true
      })
      return entry
    },
    async setFileValue(ref, kind, value, note) {
      if (!ref) throw new Error('凭据 ref 不能为空')
      if (!value) throw new Error('vault 值不能为空(空值请用 remove)')
      const file = readVaultFile()
      file[ref] = { value, kind, updatedAt: new Date().toISOString() }
      writeVaultFile(file)
      const entry: CredentialEntry = {
        ref,
        kind,
        hasFile: true,
        masked: maskSecret(value),
        updatedAt: new Date().toISOString(),
        ...(note ? { note } : {}),
      }
      await mutate((store) => {
        const i = store.credentials.findIndex((c) => c.ref === ref)
        if (i >= 0) store.credentials[i] = entry
        else store.credentials.push(entry)
        return true
      })
      return entry
    },
    async remove(ref) {
      const { credentials } = await readVault()
      const found = credentials.some((c) => c.ref === ref)
      if (!found) return false
      const file = readVaultFile()
      if (file[ref]) {
        delete file[ref]
        writeVaultFile(file)
      }
      await mutate((store) => {
        store.credentials = store.credentials.filter((c) => c.ref !== ref)
        return true
      })
      return true
    },
    resolve,
    list,
    async grantIdentity(id, agentId, allowedRefs, note) {
      if (!id || !agentId) throw new Error('identity id/agentId 不能为空')
      const entry: IdentityEntry = { id, agentId, allowedRefs: [...allowedRefs], updatedAt: new Date().toISOString(), ...(note ? { note } : {}) }
      await mutate((store) => {
        const i = store.identities.findIndex((x) => x.id === id)
        if (i >= 0) store.identities[i] = entry
        else store.identities.push(entry)
        return true
      })
      return entry
    },
    async revokeIdentity(id) {
      let removed = false
      await mutate((store) => {
        const before = store.identities.length
        store.identities = store.identities.filter((x) => x.id !== id)
        removed = store.identities.length < before
        return true
      })
      return removed
    },
    async identities() {
      return (await readVault()).identities
    },
    async upsertAccount(id, provider, accountOpts) {
      if (!id || !provider) throw new Error('account id/provider 不能为空')
      const entry: AccountEntry = {
        id,
        provider,
        status: accountOpts?.status ?? 'active',
        updatedAt: new Date().toISOString(),
        ...(accountOpts?.login ? { login: accountOpts.login } : {}),
        ...(accountOpts?.credentialRef ? { credentialRef: accountOpts.credentialRef } : {}),
      }
      await mutate((store) => {
        const i = store.accounts.findIndex((x) => x.id === id)
        if (i >= 0) store.accounts[i] = entry
        else store.accounts.push(entry)
        return true
      })
      return entry
    },
    async removeAccount(id) {
      let removed = false
      await mutate((store) => {
        const before = store.accounts.length
        store.accounts = store.accounts.filter((x) => x.id !== id)
        removed = store.accounts.length < before
        return true
      })
      return removed
    },
    async accounts() {
      return (await readVault()).accounts
    },
  }
}

/** 清空本地 vault 文件(自测/卸载辅助;Doc 账本走 remove) */
export function wipeVaultFile(stateDir: string): void {
  const file = join(stateDir.replaceAll('\\', '/'), 'credentials', 'vault.json')
  try {
    rmSync(file, { force: true })
  } catch {
    /* best-effort */
  }
}
