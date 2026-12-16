// durable/business-registry.ts — 业务清单底座(对齐 OpenWorker 业务/能力卡片的信息结构)。
// 定位:零业务底座模块 —— 只登记「这个 Agent 管哪几条业务线、各自状态/阶段/主责/KPI」,
// 不解释任何业务语义;内容由宿主/插件写入,面板只读投影。
//
// 设计约束(与 progress-list / collab-board 同范式):
//   - append-only JSONL 落 business.jsonl(business.upserted / business.removed),重启逐行回读;
//     半行/坏行/整文件读失败跳过,不阻断启动。
//   - 事件经 onEvent → capability.dataBus.publish('business.registry', event) → SSE 直达面板。
//   - 红线:业务清单写操作仅宿主/UI(不作模型工具);模型只读面仅 business_list。
//     AI 不得自行注册/修改业务线(与 PK-1 审批闸门、collab-board 核准红线同向)。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export type BusinessStatus = 'active' | 'paused' | 'planned'

export interface BusinessKpi {
  label: string
  value: string
}

export interface BusinessLine {
  id: string
  name: string
  /** 领域(平台运营/采购寻源/客户管理…),自由文本,由调用方注入 */
  domain?: string
  status: BusinessStatus
  /** 当前阶段描述(自由文本,不参与状态机) */
  stage?: string
  /** 主责(agent id / 人 / 团队) */
  owner?: string
  kpis: BusinessKpi[]
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface BusinessSnapshot {
  lines: BusinessLine[]
  counts: { total: number; active: number; paused: number; planned: number }
}

export interface BusinessRegistryOptions {
  stateDir: string
  /** 事件出口(装配时接 capability.dataBus;测试可省略) */
  onEvent?: (event: { type: string; line?: BusinessLine; id?: string; at: string }) => void
}

export interface BusinessUpsertInput {
  id?: string
  name: string
  domain?: string
  status?: BusinessStatus
  stage?: string
  owner?: string
  kpis?: BusinessKpi[]
  notes?: string
}

export interface BusinessRegistry {
  readonly extension: Extension
  upsert(input: BusinessUpsertInput): BusinessLine
  remove(id: string): boolean
  get(id: string): BusinessLine | undefined
  list(filter?: { status?: BusinessStatus; q?: string }): BusinessLine[]
  snapshot(): BusinessSnapshot
}

const STATUSES: readonly BusinessStatus[] = ['active', 'paused', 'planned']

function nowIso(): string {
  return new Date().toISOString()
}

function newId(): string {
  return `biz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function createBusinessRegistry(opts: BusinessRegistryOptions): BusinessRegistry {
  const stateDir = opts.stateDir.replaceAll('\\', '/')
  const file = join(stateDir, 'business.jsonl').replaceAll('\\', '/')
  const lines = new Map<string, BusinessLine>()

  // ---- 重启回读(半行/坏行跳过) ----
  if (existsSync(file)) {
    try {
      for (const raw of readFileSync(file, 'utf8').split('\n')) {
        const text = raw.trim()
        if (!text) continue
        try {
          const event = JSON.parse(text) as { type?: string; line?: BusinessLine; id?: string }
          if (event.type === 'business.upserted' && event.line?.id) lines.set(event.line.id, event.line)
          else if (event.type === 'business.removed' && event.id) lines.delete(event.id)
        } catch {
          // 半行(并发写)跳过
        }
      }
    } catch {
      // 整文件读失败按空清单启动(不阻断)
    }
  }

  function append(event: Record<string, unknown>): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存态
    }
  }

  function publish(event: { type: string; line?: BusinessLine; id?: string }): void {
    try {
      opts.onEvent?.({ ...event, at: nowIso() })
    } catch {
      // 事件消费方异常不影响记账
    }
  }

  function upsert(input: BusinessUpsertInput): BusinessLine {
    const name = String(input.name ?? '').trim()
    if (!name) throw new Error('业务线名称不能为空')
    const status = input.status ?? 'active'
    if (!STATUSES.includes(status)) throw new Error(`未知业务状态「${status}」，可选：${STATUSES.join('/')}`)
    const kpis = (input.kpis ?? []).map((kpi) => {
      const label = String(kpi.label ?? '').trim()
      const value = String(kpi.value ?? '').trim()
      if (!label) throw new Error('KPI label 不能为空')
      return { label, value }
    })
    const existing = input.id ? lines.get(input.id) : undefined
    const at = nowIso()
    const line: BusinessLine = {
      id: existing?.id ?? input.id ?? newId(),
      name,
      ...(input.domain !== undefined ? { domain: input.domain } : existing?.domain !== undefined ? { domain: existing.domain } : {}),
      status,
      ...(input.stage !== undefined ? { stage: input.stage } : existing?.stage !== undefined ? { stage: existing.stage } : {}),
      ...(input.owner !== undefined ? { owner: input.owner } : existing?.owner !== undefined ? { owner: existing.owner } : {}),
      kpis,
      ...(input.notes !== undefined ? { notes: input.notes } : existing?.notes !== undefined ? { notes: existing.notes } : {}),
      createdAt: existing?.createdAt ?? at,
      updatedAt: at,
    }
    lines.set(line.id, line)
    append({ type: 'business.upserted', at, line })
    publish({ type: 'business.upserted', line })
    return line
  }

  function remove(id: string): boolean {
    if (!lines.has(id)) return false
    lines.delete(id)
    const at = nowIso()
    append({ type: 'business.removed', at, id })
    publish({ type: 'business.removed', id })
    return true
  }

  function get(id: string): BusinessLine | undefined {
    return lines.get(id)
  }

  function list(filter: { status?: BusinessStatus; q?: string } = {}): BusinessLine[] {
    let out = [...lines.values()]
    if (filter.status) out = out.filter((line) => line.status === filter.status)
    if (filter.q) {
      const q = filter.q.toLowerCase()
      out = out.filter((line) =>
        [line.name, line.domain, line.stage, line.owner].some((value) => value?.toLowerCase().includes(q)),
      )
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }

  function snapshot(): BusinessSnapshot {
    const all = list()
    return {
      lines: all,
      counts: {
        total: all.length,
        active: all.filter((line) => line.status === 'active').length,
        paused: all.filter((line) => line.status === 'paused').length,
        planned: all.filter((line) => line.status === 'planned').length,
      },
    }
  }

  // ---- 模型只读工具(写仅宿主/UI) ----
  const businessListTool = defineTool({
    name: 'business_list',
    description: '查看业务清单(这个 Agent 负责的业务线、状态、阶段、主责与核心 KPI)。只读。',
    parameters: Type.Object({
      status: Type.Optional(Type.String({ description: 'active(经营中)/paused(暂停)/planned(筹备中)' })),
      q: Type.Optional(Type.String({ description: '名称/领域/阶段/主责关键词' })),
    }),
    async execute(args) {
      const status = args.status as BusinessStatus | undefined
      if (status && !STATUSES.includes(status)) {
        return { output: [{ type: 'text', text: `未知业务状态「${status}」，可选：${STATUSES.join('/')}` }] }
      }
      const listOut = list({ ...(status ? { status } : {}), ...(args.q ? { q: args.q } : {}) })
      const text =
        listOut.length === 0
          ? '暂无业务清单(未登记)'
          : listOut
              .map(
                (line) =>
                  `${line.name}${line.domain ? ` · ${line.domain}` : ''} · ${line.status}` +
                  `${line.stage ? ` · ${line.stage}` : ''}` +
                  `${line.kpis.length > 0 ? ` · ${line.kpis.map((k) => `${k.label} ${k.value}`).join(' / ')}` : ''}`,
              )
              .join('\n')
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({
    name: 'business-registry',
    tools: [businessListTool],
  })

  return { extension, upsert, remove, get, list, snapshot }
}
