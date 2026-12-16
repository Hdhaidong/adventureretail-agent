// durable/plugin-registry.ts — 插件注册表（本地安装/启停/移除）
// 定位：底座扩展点管理，不做远程商店与代码执行；插件=目录 + plugin.json。
// 红线：安装/启停/移除仅宿主/UI；模型只读 plugin_list。

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export interface PluginManifest {
  id: string
  name: string
  version: string
  entry?: string
  description?: string
  capabilities?: string[]
  enabled?: boolean
}

export interface PluginRecord extends PluginManifest {
  dir: string
  enabled: boolean
  installedAt: string
  integrity: 'ok' | 'unverified'
}

export interface PluginRegistryOptions {
  stateDir: string
  /** 启动时扫描的插件根目录（每个子目录含 plugin.json） */
  dirs?: string[]
  logger?: (level: 'warn' | 'info', message: string) => void
}

export interface PluginRegistry {
  readonly extension: Extension
  list(): PluginRecord[]
  get(id: string): PluginRecord | undefined
  install(dir: string): PluginRecord
  enable(id: string, enabled: boolean): PluginRecord | undefined
  remove(id: string): boolean
  snapshot(): { total: number; enabled: number; plugins: PluginRecord[] }
}

const ID_RE = /^[a-z][a-z0-9_-]{0,63}$/

function readManifest(dir: string): PluginManifest {
  const file = join(dir, 'plugin.json')
  if (!existsSync(file)) throw new Error(`缺少 plugin.json:${file}`)
  const raw = JSON.parse(readFileSync(file, 'utf8')) as PluginManifest
  if (!raw.id || !ID_RE.test(raw.id)) throw new Error(`非法插件 id:${String(raw.id)}`)
  if (!raw.name) throw new Error('plugin.json 缺少 name')
  if (!raw.version) throw new Error('plugin.json 缺少 version')
  if (raw.entry && !existsSync(join(dir, raw.entry))) throw new Error(`entry 不存在:${raw.entry}`)
  return raw
}

export function createPluginRegistry(opts: PluginRegistryOptions): PluginRegistry {
  const stateDir = opts.stateDir.replaceAll('\\', '/')
  const file = join(stateDir, 'plugins.jsonl')
  const logger = opts.logger ?? (() => {})
  const plugins = new Map<string, PluginRecord>()

  function append(event: Record<string, unknown>): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断
    }
  }

  function load(): void {
    if (!existsSync(file)) return
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        const event = JSON.parse(line) as { kind?: string; plugin?: PluginRecord; id?: string; enabled?: boolean }
        if (event.kind === 'plugin.installed' && event.plugin?.id) plugins.set(event.plugin.id, event.plugin)
        if (event.kind === 'plugin.enabled' && event.id) {
          const existing = plugins.get(event.id)
          if (existing) plugins.set(event.id, { ...existing, enabled: event.enabled === true })
        }
        if (event.kind === 'plugin.removed' && event.id) plugins.delete(event.id)
      } catch { /* 坏行跳过 */ }
    }
  }

  function install(dir: string): PluginRecord {
    const normalized = dir.replaceAll('\\', '/')
    if (!existsSync(normalized) || !statSync(normalized).isDirectory()) throw new Error(`插件目录不存在:${normalized}`)
    const manifest = readManifest(normalized)
    if (plugins.has(manifest.id)) throw new Error(`插件已安装:${manifest.id}`)
    const entryFile = manifest.entry ? join(normalized, manifest.entry) : undefined
    const integrity: PluginRecord['integrity'] = entryFile && existsSync(entryFile) ? 'ok' : 'unverified'
    const record: PluginRecord = {
      ...manifest,
      dir: normalized,
      enabled: manifest.enabled !== false,
      installedAt: new Date().toISOString(),
      integrity,
    }
    plugins.set(record.id, record)
    append({ kind: 'plugin.installed', at: record.installedAt, plugin: record })
    return record
  }

  function enable(id: string, enabled: boolean): PluginRecord | undefined {
    const plugin = plugins.get(id)
    if (!plugin) return undefined
    plugin.enabled = enabled
    append({ kind: 'plugin.enabled', at: new Date().toISOString(), id, enabled })
    return plugin
  }

  function remove(id: string): boolean {
    if (!plugins.has(id)) return false
    plugins.delete(id)
    append({ kind: 'plugin.removed', at: new Date().toISOString(), id })
    return true
  }

  function list(): PluginRecord[] {
    return [...plugins.values()].sort((a, b) => a.id.localeCompare(b.id))
  }

  function snapshot() {
    const all = list()
    return { total: all.length, enabled: all.filter((p) => p.enabled).length, plugins: all }
  }

  load()

  // 启动扫描：dirs 下每个子目录含 plugin.json 即登记（不覆盖已存在记录）
  for (const root of opts.dirs ?? []) {
    const dir = root.replaceAll('\\', '/')
    if (!existsSync(dir)) continue
    for (const name of readdirNames(dir)) {
      const candidate = join(dir, name)
      if (existsSync(join(candidate, 'plugin.json')) && !plugins.has(name)) {
        try {
          install(candidate)
        } catch (error) {
          logger('warn', `插件扫描失败（${candidate}）：${String(error)}`)
        }
      }
    }
  }

  const listTool = defineTool({
    name: 'plugin_list',
    description: '查看已安装插件（版本/能力/启用状态）。只读。',
    parameters: Type.Object({}),
    async execute() {
      const all = list()
      const text = all.length
        ? all.map((p) => `- ${p.id}@${p.version} ${p.enabled ? '启用' : '停用'}${p.capabilities?.length ? ` [${p.capabilities.join(',')}]` : ''}`).join('\n')
        : '暂无插件'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'plugin-registry', tools: [listTool] })

  return { extension, list, get: (id) => plugins.get(id), install, enable, remove, snapshot }
}

function readdirNames(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  } catch {
    return []
  }
}
