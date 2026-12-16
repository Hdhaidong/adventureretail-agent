// test/selftest-codemode.ts — Codemode 自测:协议桥(内存 FakeChild)覆盖 正常组合/用户错误/工具失败/超时/空码
import assert from 'node:assert/strict'
import { CodemodeRunner, type CodemodeChildLike } from '../kernel/core/codemode.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

/** 内存 FakeChild:模拟真实 bootstrap —— 收 run/result 行,执行用户代码,tools.call 回桥 */
class FakeChild implements CodemodeChildLike {
  private stdoutHandler: ((c: string | Buffer) => void) | null = null
  exitHandler: ((code: number | null, signal: string | null) => void) | null = null
  errorHandler: ((error: Error) => void) | null = null
  killed = false
  /** 宿主 executeTool 的注入点(测试断言/失败模拟用) */
  static hostExecute: ((tool: string, args: Record<string, unknown>) => Promise<{ text: string }>) | null = null

  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  private seq = 0
  private bufferIn = ''

  readonly stdin = {
    write: (chunk: string) => {
      for (const line of chunk.split('\n')) {
        if (!line.trim()) continue
        let msg: { type?: string; code?: string; id?: number; ok?: boolean; value?: unknown; error?: string }
        try {
          msg = JSON.parse(line) as typeof msg
        } catch {
          continue
        }
        if (msg.type === 'result') {
          const entry = this.pending.get(msg.id!)
          if (entry) {
            this.pending.delete(msg.id!)
            if (msg.ok) entry.resolve(msg.value)
            else entry.reject(new Error(msg.error ?? 'tool failed'))
          }
          continue
        }
        if (msg.type === 'run') {
          void this.runUser(msg.code ?? '')
        }
      }
    },
    end: () => {},
  }

  private emit(obj: unknown): void {
    this.stdoutHandler?.(JSON.stringify(obj) + '\n')
  }

  private async runUser(code: string): Promise<void> {
    const tools = {
      call: (tool: string, args: Record<string, unknown>): Promise<unknown> =>
        new Promise((resolve, reject) => {
          const id = ++this.seq
          this.pending.set(id, { resolve, reject })
          this.emit({ type: 'call', id, tool, args: args ?? {} })
        }),
    }
    try {
      const fn = new Function('tools', '"use strict"; return (async () => {' + code + '})()')
      const value = await fn(tools)
      this.emit({ type: 'done', value })
    } catch (error) {
      this.emit({ type: 'error', message: String((error as Error).message) })
    }
  }

  readonly stdout = {
    on: (event: 'data', cb: (chunk: string | Buffer) => void) => {
      if (event === 'data') this.stdoutHandler = cb
    },
  }

  on(event: string, cb: (...args: never[]) => void): void {
    if (event === 'exit') this.exitHandler = cb as never
    if (event === 'error') this.errorHandler = cb as never
  }

  kill(): void {
    this.killed = true
    this.exitHandler?.(null, 'SIGTERM')
  }
}

// 宿主工具面注入(FakeChild 的 tools.call 经桥回宿主,宿主再经桥写回结果)
async function hostExecute(tool: string, args: Record<string, unknown>): Promise<{ text: string }> {
  void args
  return { text: `tool:${tool}:ok` }
}

function makeRunner(opts?: { executeTool?: typeof hostExecute; timeoutMs?: number; failHost?: string; hangHost?: boolean }): CodemodeRunner {
  FakeChild.hostExecute = opts?.executeTool ?? hostExecute
  return new CodemodeRunner({
    executeTool: async (tool, args) => {
      if (opts?.hangHost) return new Promise(() => undefined) // 永不resolve:模拟宿主挂起
      if (opts?.failHost) throw new Error(opts.failHost)
      return FakeChild.hostExecute!(tool, args)
    },
    ...(opts?.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
    spawnImpl: () => new FakeChild() as unknown as CodemodeChildLike,
  })
}

async function main(): Promise<void> {
  // ① 组合调用:用户 JS 串行调两个工具并拼接结果(协议桥全链)
  const r1 = await makeRunner().run(
    "const a = await tools.call('t1', {}); const b = await tools.call('t2', { x: a }); return a + '+' + b;",
  )
  ok(r1.value === 'tool:t1:ok+tool:t2:ok', `组合调用应串行拼接(实际 ${JSON.stringify(r1.value)})`)
  ok(r1.calls.length === 2 && r1.calls[0]!.tool === 't1' && r1.calls[1]!.tool === 't2', '调用序列应落账')

  // ② 用户代码错误 → error 透传
  const r2 = await makeRunner().run("throw new Error('boom-code')")
  ok((r2.error ?? '').includes('boom-code') && r2.value === undefined, '用户代码错误应透传')

  // ③ 工具执行失败 → 经桥回传错误
  const r3 = await makeRunner({ failHost: 'tool-down' }).run("return await tools.call('t', {})")
  ok((r3.error ?? '').includes('tool-down'), '工具失败应经桥回传')

  // ④ 超时:宿主挂起 → 无 result 回 → kill + timedOut 如实上报(kill 同步触发 exit,文案取「提前退出/超时」其一,标志为准)
  const r4 = await makeRunner({ timeoutMs: 60, hangHost: true }).run('return await tools.call("never", {})')
  ok(r4.timedOut === true && (r4.error ?? '').length > 0, '宿主挂起应超时并如实上报(timedOut 标志)')

  // ⑤ 空代码诚实报错
  await assert.rejects(() => makeRunner().run('   '), /不能为空/, '空代码应拒绝')

  console.log(`selftest-codemode: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
