// kernel/core/telemetry.ts — P2-⑩ telemetry 最小 opt-in 契约（对齐官方 telemetry 但反向：缺省关闭，隐私优先）。
// 显式 enabled=true 才记录与上报；关闭时不记录、不上报（零采集）。通道经 emit 注入（HTTP/sink），
// 缺省无 emit = 仅本地缓冲（不发送）。零业务：事件名/数据自由，本层只做「开关 + 记录 + 委派」。

export interface TelemetryEvent {
  name: string
  at: string
  data?: Record<string, unknown>
}

export interface TelemetryOptions {
  /** 显式开启才采集；缺省 false（opt-in，隐私优先，对齐官方默认上报的反向） */
  enabled?: boolean
  /** 上报通道（注入 HTTP/sink）；缺省仅本地缓冲不发送 */
  emit?: (event: TelemetryEvent) => void
}

export class Telemetry {
  private readonly enabled: boolean
  private readonly emit?: (event: TelemetryEvent) => void
  private readonly events: TelemetryEvent[] = []

  constructor(opts: TelemetryOptions = {}) {
    this.enabled = opts.enabled === true
    this.emit = opts.emit
  }

  track(name: string, data?: Record<string, unknown>): void {
    if (!this.enabled) return
    const event: TelemetryEvent = { name, at: new Date().toISOString(), ...(data ? { data } : {}) }
    this.events.push(event)
    try {
      this.emit?.(event)
    } catch {
      // 上报失败不阻断业务
    }
  }

  /** 本地缓冲事件数（诊断用） */
  count(): number {
    return this.events.length
  }

  /** 导出缓冲快照（本地审计/调试） */
  snapshot(): TelemetryEvent[] {
    return [...this.events]
  }
}
