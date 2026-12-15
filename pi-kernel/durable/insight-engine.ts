// durable/insight-engine.ts — 业务洞察底座（零业务：信号 + 规则 → 洞察）
// 定位：底座不解释业务，只提供「信号入库 → 规则判定 → 洞察产出 → 确认」的通用链路。
// 业务方注入 signals（指标/事件数值）与 rules（阈值/停滞/趋势/缺失），底座输出 insight。
//
// 规则类型：
//   threshold  最新值越过阈值（>= / <=）
//   trend      窗口内变化百分比超过阈值
//   stagnation 窗口内几乎无变化（max-min <= epsilon）
//   missing    窗口内没有信号（断更/断供）
//
// 红线：信号写入、规则变更、确认 仅宿主/UI；模型只读 insight_list / insight_rules。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export type InsightSeverity = 'info' | 'warn' | 'critical'
export type InsightRuleKind = 'threshold' | 'trend' | 'stagnation' | 'missing'

export interface InsightSignal {
  entity: string
  metric: string
  value: number
  at: string
  labels?: Record<string, string>
}

export interface InsightRule {
  id: string
  name: string
  metric: string
  kind: InsightRuleKind
  severity: InsightSeverity
  /** threshold: 比较值；trend: 百分比（如 20 = 20%）；stagnation: epsilon；missing: 忽略 */
  threshold?: number
  /** 比较方向：gte/lte（threshold 用）；up/down（trend 用） */
  direction?: 'gte' | 'lte' | 'up' | 'down'
  windowDays?: number
  enabled?: boolean
}

export interface Insight {
  id: string
  ruleId: string
  ruleName: string
  entity: string
  metric: string
  severity: InsightSeverity
  title: string
  detail: string
  value?: number
  deltaPct?: number
  at: string
  evidence: { samples: number; first?: number; last?: number; windowDays: number }
  acknowledged?: boolean
}

export interface InsightSnapshot {
  insights: Insight[]
  counts: { total: number; critical: number; warn: number; info: number; unacked: number }
  signals: number
  rules: number
}

export interface InsightEngineOptions {
  stateDir: string
  rules?: InsightRule[]
  now?: () => number
  logger?: (level: 'warn' | 'info', message: string) => void
}

export interface InsightEngine {
  readonly extension: Extension
  addSignal(signal: InsightSignal): void
  addSignals(signals: InsightSignal[]): void
  rules(): InsightRule[]
  upsertRule(rule: InsightRule): InsightRule[]
  removeRule(id: string): boolean
  evaluate(): Insight[]
  list(filter?: { includeAcked?: boolean; severity?: InsightSeverity }): Insight[]
  acknowledge(id: string): boolean
  snapshot(): InsightSnapshot
}

const DAY = 86_400_000

const DEFAULT_RULES: InsightRule[] = [
  { id: 'metric-missing-7d', name: '指标断更（7 天）', metric: '*', kind: 'missing', severity: 'warn', windowDays: 7, enabled: true },
]

function dayKey(at: string): string {
  return at.slice(0, 10)
}

export function createInsightEngine(opts: InsightEngineOptions): InsightEngine {
  const stateDir = opts.stateDir.replaceAll('\\', '/')
  const signalsFile = join(stateDir, 'insight-signals.jsonl')
  const rulesFile = join(stateDir, 'insight-rules.jsonl')
  const acksFile = join(stateDir, 'insight-acks.jsonl')
  const now = opts.now ?? (() => Date.now())
  const logger = opts.logger ?? (() => {})

  const signals: InsightSignal[] = []
  const rulesMap = new Map<string, InsightRule>()
  const acks = new Set<string>()

  for (const rule of opts.rules ?? DEFAULT_RULES) rulesMap.set(rule.id, rule)

  function append(file: string, event: object): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存态
    }
  }

  if (existsSync(signalsFile)) {
    for (const line of readFileSync(signalsFile, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        const s = JSON.parse(line) as InsightSignal
        if (s.entity && s.metric && Number.isFinite(s.value) && s.at) signals.push(s)
      } catch { /* 坏行跳过 */ }
    }
  }
  if (existsSync(rulesFile)) {
    for (const line of readFileSync(rulesFile, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        const r = JSON.parse(line) as InsightRule
        if (r.id) rulesMap.set(r.id, r)
      } catch { /* 坏行跳过 */ }
    }
  }
  if (existsSync(acksFile)) {
    for (const line of readFileSync(acksFile, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        const a = JSON.parse(line) as { id?: string }
        if (a.id) acks.add(a.id)
      } catch { /* 坏行跳过 */ }
    }
  }

  function addSignal(signal: InsightSignal): void {
    const normalized: InsightSignal = {
      entity: String(signal.entity ?? '').trim(),
      metric: String(signal.metric ?? '').trim(),
      value: Number(signal.value),
      at: signal.at ? new Date(signal.at).toISOString() : new Date(now()).toISOString(),
      ...(signal.labels ? { labels: signal.labels } : {}),
    }
    if (!normalized.entity || !normalized.metric || !Number.isFinite(normalized.value)) {
      throw new Error('信号需包含 entity/metric/数值')
    }
    signals.push(normalized)
    append(signalsFile, normalized)
  }

  function evaluate(): Insight[] {
    const current = now()
    const byMetric = new Map<string, InsightSignal[]>()
    for (const s of signals) {
      const list = byMetric.get(s.metric) ?? []
      list.push(s)
      byMetric.set(s.metric, list)
    }
    const out: Insight[] = []
    for (const rule of rulesMap.values()) {
      if (rule.enabled === false) continue
      const metrics = rule.metric === '*' ? [...byMetric.keys()] : [rule.metric]
      for (const metric of metrics) {
        const all = (byMetric.get(metric) ?? []).slice().sort((a, b) => a.at.localeCompare(b.at))
        if (all.length === 0) continue
        const windowDays = rule.windowDays ?? 7
        const from = new Date(current - windowDays * DAY).toISOString()
        const entities = [...new Set(all.map((s) => s.entity))]
        for (const entity of entities) {
          const allEntity = all.filter((s) => s.entity === entity)
          const window = allEntity.filter((s) => s.at >= from)
          const samples = window.length || allEntity.length
          const last = (window.at(-1) ?? allEntity.at(-1))!
          const first = (window[0] ?? allEntity[0])!
          const evidence = { samples, first: first.value, last: last.value, windowDays }
          let hit: { title: string; detail: string; deltaPct?: number } | undefined
          if (rule.kind === 'threshold' && rule.threshold !== undefined) {
            const dir = rule.direction ?? 'gte'
            const pass = dir === 'gte' ? last.value >= rule.threshold : last.value <= rule.threshold
            if (!pass) {
              hit = {
                title: `${metric} ${dir === 'gte' ? '低于' : '高于'}阈值`,
                detail: `${entity} 最新 ${last.value}，阈值 ${rule.threshold}（${dir}）`,
              }
            }
          } else if (rule.kind === 'trend' && rule.threshold !== undefined && first.value !== 0) {
            const delta = ((last.value - first.value) / Math.abs(first.value)) * 100
            const dir = rule.direction ?? 'down'
            if ((dir === 'down' && delta <= -Math.abs(rule.threshold)) || (dir === 'up' && delta >= Math.abs(rule.threshold))) {
              hit = {
                title: `${metric} ${dir === 'down' ? '下滑' : '上升'} ${Math.abs(Math.round(delta))}%`,
                detail: `${entity} ${windowDays} 天内 ${first.value} → ${last.value}`,
                deltaPct: Math.round(delta),
              }
            }
          } else if (rule.kind === 'stagnation') {
            const eps = rule.threshold ?? 0
            const values = window.map((s) => s.value)
            if (values.length >= 2 && Math.max(...values) - Math.min(...values) <= eps) {
              hit = { title: `${metric} 停滞`, detail: `${entity} ${windowDays} 天内无变化（${values.length} 个点）` }
            }
          } else if (rule.kind === 'missing') {
            const stale = allEntity.at(-1)!.at < from
            if (stale) {
              hit = { title: `${metric} 断更`, detail: `${entity} 超过 ${windowDays} 天没有新信号` }
            }
          }
          if (!hit) continue
          out.push({
            id: `${rule.id}:${entity}:${metric}:${dayKey(new Date(current).toISOString())}`,
            ruleId: rule.id,
            ruleName: rule.name,
            entity,
            metric,
            severity: rule.severity,
            title: hit.title,
            detail: hit.detail,
            ...(Number.isFinite(last.value) ? { value: last.value } : {}),
            ...(hit.deltaPct !== undefined ? { deltaPct: hit.deltaPct } : {}),
            at: new Date(current).toISOString(),
            evidence,
            acknowledged: acks.has(`${rule.id}:${entity}:${metric}:${dayKey(new Date(current).toISOString())}`),
          })
        }
      }
    }
    return out.sort((a, b) => {
      const rank = { critical: 0, warn: 1, info: 2 } as const
      return rank[a.severity] - rank[b.severity] || a.title.localeCompare(b.title)
    })
  }

  function list(filter: { includeAcked?: boolean; severity?: InsightSeverity } = {}): Insight[] {
    let result = evaluate()
    if (!filter.includeAcked) result = result.filter((i) => !i.acknowledged)
    if (filter.severity) result = result.filter((i) => i.severity === filter.severity)
    return result
  }

  function acknowledge(id: string): boolean {
    if (!id) return false
    acks.add(id)
    append(acksFile, { id, at: new Date(now()).toISOString() })
    return true
  }

  function rules(): InsightRule[] {
    return [...rulesMap.values()]
  }

  function upsertRule(rule: InsightRule): InsightRule[] {
    if (!rule.id || !rule.metric || !rule.kind) throw new Error('规则需包含 id/metric/kind')
    rulesMap.set(rule.id, { ...rule, enabled: rule.enabled !== false })
    append(rulesFile, rule)
    return rules()
  }

  function removeRule(id: string): boolean {
    if (!rulesMap.has(id)) return false
    rulesMap.delete(id)
    append(rulesFile, { id, removed: true })
    return true
  }

  function snapshot(): InsightSnapshot {
    const all = evaluate()
    return {
      insights: all,
      counts: {
        total: all.length,
        critical: all.filter((i) => i.severity === 'critical').length,
        warn: all.filter((i) => i.severity === 'warn').length,
        info: all.filter((i) => i.severity === 'info').length,
        unacked: all.filter((i) => !i.acknowledged).length,
      },
      signals: signals.length,
      rules: rulesMap.size,
    }
  }

  const listTool = defineTool({
    name: 'insight_list',
    description: '查看当前业务洞察（阈值/趋势/停滞/断更）。只读。',
    parameters: Type.Object({ severity: Type.Optional(Type.String({ description: 'info|warn|critical' })) }),
    async execute(args) {
      const severity = args.severity as InsightSeverity | undefined
      const items = list(severity ? { severity } : {})
      const text = items.length
        ? items.map((i) => `[${i.severity}] ${i.title} — ${i.detail}`).join('\n')
        : '暂无洞察'
      return { output: [{ type: 'text', text }] }
    },
  })

  const rulesTool = defineTool({
    name: 'insight_rules',
    description: '查看洞察规则（阈值/趋势/停滞/断更）。只读。',
    parameters: Type.Object({}),
    async execute() {
      const items = rules()
      const text = items.length
        ? items.map((r) => `- ${r.id} ${r.kind} metric=${r.metric} severity=${r.severity}${r.threshold !== undefined ? ` threshold=${r.threshold}` : ''}`).join('\n')
        : '暂无规则'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'insight-engine', tools: [listTool, rulesTool] })

  return { extension, addSignal, addSignals: (list) => list.forEach(addSignal), rules, upsertRule, removeRule, evaluate, list, acknowledge, snapshot }
}
