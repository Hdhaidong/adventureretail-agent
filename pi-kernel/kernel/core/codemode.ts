// kernel/core/codemode.ts — Codemode(对齐 pi 内置 Codemode 语义):agent 写 JS 组合工具调用。
// 设计(v2.6 对齐):
//   - 独立 node 子进程执行用户代码(与宿主进程隔离);工具调用经 JSONL 桥回宿主咽喉点
//     (executeTool = 审批+审计同一咽喉,治理不旁路);
//   - 沙箱边界(诚实):独立进程 + 审批闸 + 超时强杀 + node:vm 包一层用户代码。
//     node:vm 不是安全边界(对齐 containerization.md 的容器化建议);企业强隔离走 docker 供应商同一套部署;
//   - transport 可注入(测试用内存桥,无 OS 管道依赖);超时 = kill + timedOut 如实上报。
// 协议(逐行 JSON):
//   parent→child {type:'run', code} / {type:'result', id, ok, value?, error?}
//   child→parent {type:'call', id, tool, args} / {type:'done', value} / {type:'error', message}

import { spawn } from 'node:child_process'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import type { ApprovalGate } from '../../extensions/approval-audit.ts'

export interface CodemodeToolCall {
  tool: string
  args: Record<string, unknown>
}

export interface CodemodeResult {
  value?: unknown
  error?: string
  timedOut?: boolean
  /** 实际发生的工具调用序列(审计/断言用) */
  calls: CodemodeToolCall[]
}

export interface CodemodeChildLike {
  stdin: { write(chunk: string): void; end(): void }
  stdout: { on(event: 'data', cb: (chunk: string | Buffer) => void): void }
  on(event: 'exit', cb: (code: number | null, signal: string | null) => void): void
  on(event: 'error', cb: (error: Error) => void): void
  kill(): void
}

export interface CodemodeOptions {
  /** 工具执行咽喉点(宿主接 executeTool/agentRuntime;审批/审计在此生效) */
  executeTool: (tool: string, args: Record<string, unknown>) => Promise<{ text: string }>
  /** 整体超时毫秒(缺省 30000;到点 kill 并如实上报 timedOut) */
  timeoutMs?: number
  /** 子进程启动注入(缺省 spawn 本机 node -e bootstrap;测试注入内存桥) */
  spawnImpl?: (argv: string[]) => CodemodeChildLike
  /** bootstrap 源覆盖(测试用;缺省内嵌) */
  bootstrapSource?: string
}

/** 子进程 bootstrap:stdin 收 run/result,执行用户代码;tools.call 经 stdout 桥回宿主 */
export const CODEMODE_BOOTSTRAP = String.raw`
const readline = require('node:readline')
const rl = readline.createInterface({ input: process.stdin, terminal: false })
let seq = 0
const pending = new Map()
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n') }
const tools = {
  call: (tool, args) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    send({ type: 'call', id, tool, args: args ?? {} })
  }),
}
rl.on('line', (line) => {
  if (!line.trim()) return
  let msg
  try { msg = JSON.parse(line) } catch { return }
  if (msg.type === 'result') {
    const entry = pending.get(msg.id)
    if (!entry) return
    pending.delete(msg.id)
    if (msg.ok) entry.resolve(msg.value)
    else entry.reject(new Error(msg.error ?? 'tool call failed'))
  }
  if (msg.type === 'run') {
    ;(async () => {
      const fn = new Function('tools', '"use strict"; return (async () => {' + msg.code + '})()')
      const value = await fn(tools)
      send({ type: 'done', value })
    })().catch((error) => send({ type: 'error', message: String((error && error.message) || error) }))
  }
})
`

export class CodemodeRunner {
  private readonly calls: CodemodeToolCall[] = []

  constructor(private readonly opts: CodemodeOptions) {}

  /** 单次执行:每 run 一个新子进程(崩溃/超时不污染宿主;调用历史按 runner 累计) */
  async run(code: string): Promise<CodemodeResult> {
    if (!code || !code.trim()) throw new Error('codemode:代码不能为空')
    const timeoutMs = this.opts.timeoutMs ?? 30_000
    const spawnImpl =
      this.opts.spawnImpl ??
      ((argv: string[]) => spawn(argv[0]!, argv.slice(1), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })) as unknown as (argv: string[]) => CodemodeChildLike
    const bootstrap = this.opts.bootstrapSource ?? CODEMODE_BOOTSTRAP

    const child = spawnImpl([process.execPath, '-e', bootstrap])
    const calls: CodemodeToolCall[] = []
    let buffer = ''
    let settled = false
    let timedOut = false

    return new Promise<CodemodeResult>((resolve) => {
      const finish = (result: Omit<CodemodeResult, 'calls'>) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        try {
          child.stdin.end()
        } catch {
          /* stdin 已关 */
        }
        resolve({ ...result, calls: [...calls] })
      }
      const timer = setTimeout(() => {
        timedOut = true
        try {
          child.kill()
        } catch {
          /* 已退出 */
        }
        finish({ error: `codemode 超时(${timeoutMs}ms)`, timedOut: true })
      }, timeoutMs)

      child.on('error', (error) => finish({ error: `codemode 子进程启动失败:${error.message}` }))
      child.on('exit', () => finish({ error: 'codemode 子进程提前退出', ...(timedOut ? { timedOut: true } : {}) }))
      child.stdout.on('data', (chunk) => {
        buffer += String(chunk)
        let idx = buffer.indexOf('\n')
        while (idx >= 0) {
          const line = buffer.slice(0, idx).trim()
          buffer = buffer.slice(idx + 1)
          if (line) void this.handleChildLine(line, child, finish, calls, () => timedOut)
          idx = buffer.indexOf('\n')
        }
      })

      this.safeWrite(child, { type: 'run', code })
    })
  }

  /** 子进程写入(EPIPE 防护:stdin 已关/子进程退出不炸宿主) */
  private safeWrite(child: CodemodeChildLike, obj: Record<string, unknown>): void {
    try {
      child.stdin.write(`${JSON.stringify(obj)}\n`)
    } catch {
      /* 写失败按子进程已退出处理 */
    }
  }

  private async handleChildLine(
    line: string,
    child: CodemodeChildLike,
    finish: (result: Omit<CodemodeResult, 'calls'>) => void,
    calls: CodemodeToolCall[],
    isTimedOut: () => boolean,
  ): Promise<void> {
    let msg: { type?: string; id?: number; tool?: string; args?: Record<string, unknown>; value?: unknown; message?: string }
    try {
      msg = JSON.parse(line) as typeof msg
    } catch {
      return
    }
    if (msg.type === 'call' && msg.tool) {
      const call: CodemodeToolCall = { tool: msg.tool, args: msg.args ?? {} }
      calls.push(call)
      if (isTimedOut()) return
      try {
        const result = await this.opts.executeTool(call.tool, call.args)
        this.safeWrite(child, { type: 'result', id: msg.id, ok: true, value: result.text })
      } catch (error) {
        this.safeWrite(child, { type: 'result', id: msg.id, ok: false, error: String((error as Error).message) })
      }
      return
    }
    if (msg.type === 'done') {
      finish({ value: msg.value })
      return
    }
    if (msg.type === 'error') {
      finish({ error: msg.message ?? 'codemode 执行错误' })
    }
  }
}

// ---------------------------------------------------------------------------
// 工具面:code_mode(经 pi-durable 嵌套调用设计 —— api.executeTool 即审批+审计咽喉)
// ---------------------------------------------------------------------------

export interface CodemodeToolOptions {
  /** 审批闸门:code_mode 为写操作(子进程副作用),走升级协议(首拒→原样重试→人工确认) */
  gate?: ApprovalGate
  /** 整体超时毫秒(缺省 30000) */
  timeoutMs?: number
  /** 输出截断(缺省 10000) */
  maxChars?: number
}

export function defineCodemodeTool(opts: CodemodeToolOptions = {}): Extension {
  const maxChars = opts.maxChars ?? 10_000
  const truncate = (text: string): string => (text.length > maxChars ? `${text.slice(0, maxChars)}\n…(截断,共 ${text.length} 字符)` : text)
  const tool = defineTool({
    name: 'code_mode',
    description:
      'Codemode:写一段 JS 组合调用全部已注册工具(独立子进程执行,tools.call(name,args) 即审批+审计咽喉;' +
      '整体超时强杀;写操作走审批升级协议:首拒→原样重试→人工确认)',
    parameters: Type.Object({
      code: Type.String({ description: 'JS 代码(异步函数体):用 await tools.call("工具名", 参数) 组合调用;return 最终结果' }),
    }),
    execute: async (args, api, context) => {
      // 审批升级协议(与 coding-tools bash 同一握手)
      if (opts.gate) {
        const decision = await opts.gate.checkWithEscalation({ tool: 'code_mode', input: { ...args } })
        if (!decision.approved) {
          const hint = decision.escalationHint ? ` ${decision.escalationHint}` : ''
          throw new Error(`审批拒绝(${decision.via}):${decision.reason ?? '写操作需人工确认'}${hint}`)
        }
      }
      const runner = new CodemodeRunner({
        executeTool: async (tool, targs) => {
          const nested = await api.executeTool(tool, targs as never, context)
          const parts: string[] = []
          for (const item of (nested as { output?: Array<{ type?: string; text?: string }> }).output ?? []) {
            if (item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
          }
          return { text: parts.join('\n') }
        },
        timeoutMs: opts.timeoutMs,
      })
      const result = await runner.run(String(args.code))
      if (result.error) throw new Error(`code_mode 失败:${result.error}`)
      const callLines = result.calls.map((c) => `- ${c.tool}(${JSON.stringify(c.args).slice(0, 120)})`)
      const text = [
        String(result.value ?? ''),
        '',
        `[codemode 工具调用 ${result.calls.length} 次]`,
        ...callLines,
      ].join('\n')
      return { output: [{ type: 'text', text: truncate(text) }] }
    },
  })
  const extension = defineExtension({ name: 'codemode', tools: [tool] })
  return extension
}
