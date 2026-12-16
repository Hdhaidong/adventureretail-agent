// 分层:core(会话引擎)—— 对标 codex-rs 的 codex-core crate。
// 依赖方向:仅向下依赖 protocol 层(types.ts),禁止反向依赖宿主(kernel.ts)。
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface RolloutEntry {
  seq: number
  time: string
  type: string
  payload: unknown
}

/**
 * 会话滚存日志(吸收 codex-rs rollout crate 的核心形态):
 * 只追加、永不改写 —— 每条带会话内单调递增的 seq,事后可完整回放,
 * 进程崩溃后重开同一文件可无缝续写(seq 从断点继续)。
 *
 * 与 audit-log 的分工:审计记「内核全局发生了什么」(跨会话、运营视角),
 * rollout 记「单个会话内部发生了什么」(回合/步骤/折叠,事件溯源视角)。
 * 会话状态本身不需要持久化:重启后从日志重放即可重建。
 *
 * 容错:进程被杀可能留下半行 JSON —— 读取时跳过无法解析的行,
 * 续写仍从最后一个完整行的 seq 之后开始,坏行不会被二次写入放大。
 */
export class RolloutLog {
  private nextSeq = 1
  private readonly cache: RolloutEntry[] = []

  constructor(readonly file: string) {
    if (!existsSync(file)) return
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const entry = JSON.parse(trimmed) as RolloutEntry
        if (typeof entry.seq !== 'number' || typeof entry.type !== 'string') continue
        this.cache.push(entry)
        if (entry.seq >= this.nextSeq) this.nextSeq = entry.seq + 1
      } catch {
        // 半行损坏:跳过,以完整行为准
      }
    }
  }

  append(type: string, payload: unknown): RolloutEntry {
    const entry: RolloutEntry = { seq: this.nextSeq++, time: new Date().toISOString(), type, payload }
    this.cache.push(entry)
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      appendFileSync(this.file, `${JSON.stringify(entry)}\n`)
    } catch {
      // 与审计同一取舍:滚存写入失败不阻断主流程,内存副本仍保序可读
    }
    return entry
  }

  load(): readonly RolloutEntry[] {
    return this.cache
  }

  tail(n: number): readonly RolloutEntry[] {
    return n >= this.cache.length ? this.cache : this.cache.slice(-n)
  }
}
