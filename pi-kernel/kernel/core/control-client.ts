// kernel/core/control-client.ts — P0-② SDK 客户端库：外部程序（CLI/桌面壳）用它跟内核走 JSONL RPC。
// 面向任意「能发一行、收一行」的双工通道（子进程 stdin/stdout、socket、in-process bridge），
// 按 id 关联请求与响应，暴露类型化方法。零业务：不内置任何业务命令，命令面与 ControlRpc 一一对应。

export interface ControlClientOptions {
  /** 发送一行请求（客户端 → 内核） */
  send: (line: string) => void
  /** 订阅响应（内核 → 客户端），回调收到一行原始 JSONL */
  onMessage: (handler: (line: string) => void) => void
}

export interface ControlClientResult {
  text?: string
  sessionId?: string | null
  sessions?: string[]
  steerPending?: boolean
}

interface PendingEntry {
  resolve: (v: ControlClientResult) => void
  reject: (e: Error) => void
}

export class ControlClient {
  private readonly pending = new Map<string | number, PendingEntry>()
  private seq = 0

  constructor(private readonly opts: ControlClientOptions) {
    opts.onMessage((line) => this.handleLine(line))
  }

  private handleLine(line: string): void {
    let resp: { id?: string | number; ok?: boolean; result?: ControlClientResult; error?: string }
    try {
      resp = JSON.parse(line) as typeof resp
    } catch {
      return // 非 JSON 帧忽略（如日志行），协议帧一律是 JSON
    }
    const entry = this.pending.get(resp.id as string | number)
    if (!entry) return
    this.pending.delete(resp.id as string | number)
    if (resp.ok) entry.resolve(resp.result ?? {})
    else entry.reject(new Error(resp.error ?? 'unknown error'))
  }

  private request(method: string, params: Record<string, unknown>): Promise<ControlClientResult> {
    const id = ++this.seq
    const promise = new Promise<ControlClientResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
    })
    this.opts.send(JSON.stringify({ id, method, params }))
    return promise
  }

  newSession(agentId: string): Promise<ControlClientResult> {
    return this.request('new_session', { agentId })
  }

  prompt(agentId: string, input: string, sessionId?: string): Promise<ControlClientResult> {
    return this.request('prompt', { agentId, input, ...(sessionId ? { sessionId } : {}) })
  }

  followUp(sessionId: string, input: string): Promise<ControlClientResult> {
    return this.request('follow_up', { sessionId, input })
  }

  abort(sessionId: string): Promise<ControlClientResult> {
    return this.request('abort', { sessionId })
  }

  steer(sessionId: string, message: string): Promise<ControlClientResult> {
    return this.request('steer', { sessionId, message })
  }

  clearQueue(sessionId: string): Promise<ControlClientResult> {
    return this.request('clear_queue', { sessionId })
  }

  listSessions(): Promise<ControlClientResult> {
    return this.request('list_sessions', {})
  }
}
