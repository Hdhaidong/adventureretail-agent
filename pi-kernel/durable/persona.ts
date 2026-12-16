// durable/persona.ts — Persona 硬规则底座（OpenWorker persona 制度参考）
// 定位：底座零业务 —— 只管理「当前 persona 的硬规则清单」，不解释业务语义。
// 目的：把「一次只推进一步 / 引用具体数字 / 数据不足如实说明 / 写操作必须审批」
//       这类行为约束从散落提示词收进可切换、可版本化的 persona。
//
// 形态：
//   - 内置 persona（default / ops / analyst），规则数组；
//   - 自定义 persona：dirs 下每个目录放 persona.json {id,name,description,rules[]}；
//   - 当前 persona 持久化到 <stateDir>/persona.json（宿主/UI 切换，AI 不可自选）；
//   - 模型只读工具 persona_list（当前 persona + 规则）。
// 红线：切换 persona 仅宿主/UI（CLI /persona <id>），不作模型工具。

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export interface Persona {
  id: string
  name: string
  description?: string
  rules: string[]
}

export const BUILTIN_PERSONAS: Persona[] = [
  {
    id: 'default',
    name: '默认',
    description: '通用基线：直接、克制、不编造',
    rules: [
      '回答先给结论，再给依据；不绕弯。',
      '引用具体数字（库存/销量/金额/日期）；没有数据就如实说没有。',
      '写操作必须经审批；被拒绝后不自行重试同类写入。',
    ],
  },
  {
    id: 'ops',
    name: '运营',
    description: '运营值守：一次一步、异常优先、数字说话',
    rules: [
      '一次只推进一步管线；阶段跃迁必须过守卫，守卫拒绝原样转述。',
      '异常优先：先报断货/超时/超耗等硬异常，再报常规进展。',
      '所有结论必须带数字（数量/金额/天数/环比）；数据不足时明说。',
      '涉及外发/改价/补货等写操作，先说明影响再请求审批。',
    ],
  },
  {
    id: 'analyst',
    name: '分析',
    description: '分析视角：拆口径、给区间、标注不确定性',
    rules: [
      '先声明数据口径与时间窗口，再给结论。',
      '给区间与置信度，避免单点断言。',
      '区分“已知事实 / 推断 / 未知”，不把推断写成事实。',
    ],
  },
]

export interface PersonaRuntimeOptions {
  stateDir: string
  /** 自定义 persona 目录（每个目录一个 persona.json） */
  dirs?: string[]
  /** 初始 persona（无持久化状态时生效） */
  initialId?: string
  logger?: (level: 'info' | 'warn' | 'error', message: string) => void
}

export interface PersonaRuntime {
  readonly extension: Extension
  list(): Persona[]
  active(): string
  get(id?: string): Persona | undefined
  select(id: string): Persona
  scope(): { persona: Persona; rules: string[] }
}

export function createPersonaRuntime(opts: PersonaRuntimeOptions): PersonaRuntime {
  const logger = opts.logger ?? (() => {})
  const stateFile = join(opts.stateDir, 'persona.json').replaceAll('\\', '/')
  const personas = new Map<string, Persona>()
  for (const persona of BUILTIN_PERSONAS) personas.set(persona.id, persona)

  for (const dir of (opts.dirs ?? []).map((d) => d.replaceAll('\\', '/'))) {
    const file = join(dir, 'persona.json')
    if (!existsSync(file)) {
      logger('warn', `persona 清单不存在，跳过：${file}`)
      continue
    }
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Persona>
      if (!raw.id || !Array.isArray(raw.rules)) {
        logger('warn', `persona 清单缺 id/rules，跳过：${file}`)
        continue
      }
      personas.set(raw.id, {
        id: raw.id,
        name: raw.name ?? raw.id,
        ...(raw.description ? { description: raw.description } : {}),
        rules: raw.rules.map(String),
      })
    } catch (error) {
      logger('warn', `persona 加载失败（${file}）：${String(error)}`)
    }
  }

  let activeId = opts.initialId && personas.has(opts.initialId) ? opts.initialId : 'default'
  if (existsSync(stateFile)) {
    try {
      const saved = JSON.parse(readFileSync(stateFile, 'utf8')) as { active?: string }
      if (saved.active && personas.has(saved.active)) activeId = saved.active
    } catch {
      // 坏文件按默认 persona 启动
    }
  }

  function persist(): void {
    try {
      mkdirSync(dirname(stateFile), { recursive: true })
      writeFileSync(stateFile, JSON.stringify({ active: activeId }, null, 2), 'utf8')
    } catch (error) {
      logger('warn', `persona 落盘失败：${String(error)}`)
    }
  }

  function list(): Persona[] {
    return [...personas.values()].sort((a, b) => (a.id === 'default' ? -1 : b.id === 'default' ? 1 : a.id.localeCompare(b.id)))
  }

  function get(id?: string): Persona | undefined {
    return personas.get(id ?? activeId)
  }

  function select(id: string): Persona {
    const persona = personas.get(id)
    if (!persona) throw new Error(`未知 persona「${id}」，可选：${list().map((p) => p.id).join('/')}`)
    activeId = id
    persist()
    return persona
  }

  function scope() {
    const persona = personas.get(activeId) ?? BUILTIN_PERSONAS[0]!
    return { persona, rules: [...persona.rules] }
  }

  const listTool = defineTool({
    name: 'persona_list',
    description: '查看当前 persona 与其硬规则（只读）。',
    parameters: Type.Object({}),
    async execute() {
      const current = scope()
      const text =
        `当前 persona：${current.persona.id} · ${current.persona.name}` +
        `${current.persona.description ? `（${current.persona.description}）` : ''}\n` +
        current.rules.map((rule, index) => `${index + 1}. ${rule}`).join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'persona', tools: [listTool] })

  return { extension, list, active: () => activeId, get, select, scope }
}
