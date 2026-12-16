// durable/skills-registry.ts — Skill 能力登记底座（星轨 skills-manifest 数据模型对齐）
// 定位：底座零业务 —— 只管理「能力清单」的生命周期登记（创建/安装/启停/发布），
//       不解释能力本身的业务语义。
//
// 形态：
//   - 持久化登记表 <stateDir>/skills.json（version:1, skills[]）；
//   - 预置能力：dirs 下每个目录的 skill.json（name 必填，其余对齐星轨字段）；
//   - create：登记新能力（version 0.1.0 / source 'local' / enabled true）；
//   - install：从来源目录（skill.json）或 manifest 文件路径导入登记；
//   - publish：本地发布戳（publishedAt；无远端市场对接 —— 纯底座诚实语义）；
//   - 模型只读工具 skills_list（清单投影）。
// 红线：create/install/publish/启停 仅宿主/UI（面板写端点），不作模型工具。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

/** 星轨 skills-manifest 对齐的能力清单条目 */
export interface SkillManifest {
  name: string
  version?: string
  source?: string
  enabled?: boolean
  type?: string
  alias?: string
  description?: string
  requiresCloud?: boolean
  /** 本地发布戳（publish 登记；未发布无此字段） */
  publishedAt?: string
}

export interface SkillsRuntimeOptions {
  stateDir: string
  /** 预置能力目录（每个目录一个 skill.json） */
  dirs?: string[]
  logger?: (level: 'info' | 'warn' | 'error', message: string) => void
}

export interface SkillsRuntime {
  readonly extension: Extension
  list(): SkillManifest[]
  setEnabled(name: string, enabled: boolean): SkillManifest
  create(input: { name: string; description?: string; type?: string }): SkillManifest
  install(input: { source: string }): SkillManifest
  publish(input: { name: string }): SkillManifest
}

const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/

/** 读取并校验单个 skill manifest（坏清单抛错，由调用方决定 warn 跳过或 400） */
function parseManifest(raw: unknown, origin: string): SkillManifest {
  if (typeof raw !== 'object' || raw === null) throw new Error(`${origin}: manifest 不是 JSON 对象`)
  const rec = raw as Record<string, unknown>
  if (typeof rec.name !== 'string' || !NAME_RE.test(rec.name)) {
    throw new Error(`${origin}: name 缺失或非法（仅字母数字与 . _ -）`)
  }
  const out: SkillManifest = { name: rec.name }
  if (typeof rec.version === 'string') out.version = rec.version
  if (typeof rec.source === 'string') out.source = rec.source
  if (typeof rec.enabled === 'boolean') out.enabled = rec.enabled
  if (typeof rec.type === 'string') out.type = rec.type
  if (typeof rec.alias === 'string') out.alias = rec.alias
  if (typeof rec.description === 'string') out.description = rec.description
  if (rec.requiresCloud === true) out.requiresCloud = true
  if (typeof rec.publishedAt === 'string') out.publishedAt = rec.publishedAt
  return out
}

export function createSkillsRuntime(opts: SkillsRuntimeOptions): SkillsRuntime {
  const logger = opts.logger ?? (() => {})
  const stateFile = join(opts.stateDir, 'skills.json').replaceAll('\\', '/')
  const registry = new Map<string, SkillManifest>()

  // 预置能力：dirs 下每个目录的 skill.json（只读种子，坏清单 warn 跳过）
  for (const dir of (opts.dirs ?? []).map((d) => d.replaceAll('\\', '/'))) {
    const file = join(dir, 'skill.json')
    if (!existsSync(file)) {
      logger('warn', `skill manifest 不存在，跳过：${file}`)
      continue
    }
    try {
      const manifest = parseManifest(JSON.parse(readFileSync(file, 'utf8')), file)
      registry.set(manifest.name, { ...manifest, source: manifest.source ?? dir })
    } catch (error) {
      logger('warn', `skill 预置加载失败（${file}）：${String(error)}`)
    }
  }

  // 持久化登记表：<stateDir>/skills.json（运行时写操作均落盘于此）
  if (existsSync(stateFile)) {
    try {
      const saved = JSON.parse(readFileSync(stateFile, 'utf8')) as { skills?: unknown }
      for (const entry of Array.isArray(saved.skills) ? saved.skills : []) {
        try {
          const manifest = parseManifest(entry, stateFile)
          registry.set(manifest.name, manifest)
        } catch (error) {
          logger('warn', `skills.json 条目跳过：${String(error)}`)
        }
      }
    } catch (error) {
      logger('warn', `skills.json 读取失败（按空登记启动）：${String(error)}`)
    }
  }

  function persist(): void {
    try {
      mkdirSync(dirname(stateFile), { recursive: true })
      writeFileSync(stateFile, JSON.stringify({ version: 1, skills: list() }, null, 2), 'utf8')
    } catch (error) {
      logger('warn', `skills.json 落盘失败：${String(error)}`)
    }
  }

  function list(): SkillManifest[] {
    return [...registry.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  function require(name: string): SkillManifest {
    const manifest = registry.get(name)
    if (!manifest) {
      throw new Error(`未知能力「${name}」，已登记：${list().map((s) => s.name).join(' / ') || '（空）'}`)
    }
    return manifest
  }

  function setEnabled(name: string, enabled: boolean): SkillManifest {
    const manifest = { ...require(name), enabled }
    registry.set(manifest.name, manifest)
    persist()
    return manifest
  }

  function create(input: { name: string; description?: string; type?: string }): SkillManifest {
    const name = input.name.trim()
    if (!NAME_RE.test(name)) throw new Error(`name 非法（仅字母数字与 . _ -）：${name}`)
    if (registry.has(name)) throw new Error(`能力已存在「${name}」（先卸载或改名）`)
    const manifest: SkillManifest = {
      name,
      version: '0.1.0',
      source: 'local',
      enabled: true,
      type: input.type?.trim() || 'skill',
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    }
    registry.set(name, manifest)
    persist()
    logger('info', `skill 创建：${name}`)
    return manifest
  }

  function install(input: { source: string }): SkillManifest {
    const source = input.source.trim().replaceAll('\\', '/')
    if (!source) throw new Error('source 不能为空（manifest 路径或目录）')
    const file = source.endsWith('.json') ? source : join(source, 'skill.json')
    if (!existsSync(file)) throw new Error(`来源 manifest 不存在：${file}`)
    let manifest: SkillManifest
    try {
      manifest = parseManifest(JSON.parse(readFileSync(file, 'utf8')), file)
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : `manifest 解析失败：${file}`)
    }
    manifest = { ...manifest, source, enabled: manifest.enabled ?? true }
    registry.set(manifest.name, manifest)
    persist()
    logger('info', `skill 安装：${manifest.name}（${source}）`)
    return manifest
  }

  function publish(input: { name: string }): SkillManifest {
    const manifest = { ...require(input.name), publishedAt: new Date().toISOString() }
    registry.set(manifest.name, manifest)
    persist()
    logger('info', `skill 发布（本地登记戳）：${manifest.name}`)
    return manifest
  }

  const listTool = defineTool({
    name: 'skills_list',
    description: '查看已登记能力清单（只读；创建/安装/发布/启停仅宿主/UI）。',
    parameters: Type.Object({}),
    async execute() {
      const rows = list()
      const text =
        rows.length === 0
          ? '能力清单为空（创建/安装仅宿主/UI）。'
          : rows
              .map(
                (s) =>
                  `- ${s.name}${s.version ? `@${s.version}` : ''}${s.enabled === false ? ' [停用]' : ''}` +
                  `${s.description ? ` — ${s.description}` : ''}`,
              )
              .join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'skills', tools: [listTool] })

  return { extension, list, setEnabled, create, install, publish }
}
