// kernel/core/experience.ts — 自进化（经验积累，对标 Muse「Learning on the Job」）。
// 每次 agent 任务跑完记录「任务 → 方案 → 结果 → 教训」，新任务开始时召回相似历史经验注入提示词，
// 同任务反复做沉淀出最佳实践（evolve）。v1 关键词打分检索；v2 换 embedding 向量。
// 零业务：经验内容由调用方定义，本层只做「落盘 + 召回 + 聚合」。

export type ExperienceEntry = {
  id: string
  task: string
  approach: string
  result: 'ok' | 'failed'
  lesson: string
  tags: string[]
  at: string
}

export interface ExperienceInput {
  task: string
  approach: string
  result: 'ok' | 'failed'
  lesson: string
  tags?: string[]
}

export class ExperienceStore {
  private readonly entries: ExperienceEntry[] = []
  private seq = 0

  record(input: ExperienceInput): ExperienceEntry {
    const entry: ExperienceEntry = {
      id: `exp-${++this.seq}`,
      task: input.task,
      approach: input.approach,
      result: input.result,
      lesson: input.lesson,
      tags: input.tags ?? [],
      at: new Date().toISOString(),
    }
    this.entries.push(entry)
    return entry
  }

  /** 召回：query 与 task/tags/lesson 做字符级重叠打分（中英皆可），降序返回 top N */
  recall(query: string, limit = 3): Array<{ entry: ExperienceEntry; score: number }> {
    return this.entries
      .map((entry) => ({ entry, score: scoreEntry(query, entry) }))
      .filter((e) => e.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
  }

  /** 进化：聚合某类任务的成功经验 → 最佳实践（去重拼接） */
  evolve(task: string): { matched: number; okCount: number; bestPractice: string } {
    const recalled = this.recall(task, 50).map((e) => e.entry)
    const oks = recalled.filter((e) => e.result === 'ok')
    const lessons = [...new Set(oks.map((e) => e.lesson).filter((l) => l.length > 0))]
    return {
      matched: recalled.length,
      okCount: oks.length,
      bestPractice: lessons.length === 0 ? '(暂无成功经验)' : lessons.join('；'),
    }
  }

  list(): ExperienceEntry[] {
    return [...this.entries]
  }

  count(): number {
    return this.entries.length
  }
}

export function scoreEntry(query: string, entry: ExperienceEntry): number {
  const q = query.toLowerCase().replace(/\s+/g, '')
  const hay = `${entry.task} ${entry.tags.join(' ')} ${entry.lesson}`.toLowerCase().replace(/\s+/g, '')
  if (q.length === 0) return 0
  if (q.length === 1) return hay.includes(q) ? 100 : 0
  const qBigrams = new Set(bigrams(q))
  const hits = [...qBigrams].filter((b) => hay.includes(b)).length
  return hits > 0 ? Math.round((hits / qBigrams.size) * 100) : 0
}

/** 连续二元组（2-char sliding window），中英文皆可，比单字符更抗误匹配 */
function bigrams(s: string): string[] {
  const out: string[] = []
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2))
  return out
}

/** 把召回的经验注入 systemPrompt（自进化闭环：新任务带历史经验） */
export function injectExperiences(systemPrompt: string, recalled: Array<{ entry: ExperienceEntry; score: number }>): string {
  if (recalled.length === 0) return systemPrompt
  const lines = recalled.map((r) => `- [${r.entry.result}] ${r.entry.task} → ${r.entry.lesson || r.entry.approach}`)
  return `${systemPrompt}\n\n【历史经验（自进化）】\n${lines.join('\n')}`
}
