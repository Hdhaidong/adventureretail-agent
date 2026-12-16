// cli/control-main.ts — 控制协议 CLI 入口(P0 v2 深挖遗留②,对齐 coding-agent stdin/stdout JSONL)。
// 外部程序(CLI/桌面壳/SDK)spawn 本入口,经 stdin/stdout 每行一帧 JSON 双向通信:
//   请求:{ id, method, params }  method ∈ new_session/prompt/follow_up/abort/steer/clear_queue/list_sessions
//   响应:{ id, ok, result? | error }
// 模型口径与 agent-native-main 一致:AGENT_MODEL_BASE_URL/NAME/API_KEY,缺省 faux(可启动,mock 回复)。
// 日志纪律:**stdout 只走协议帧**;人类可读日志一律 stderr(ready 标记也在 stderr,不污染协议流)。
// 退出纪律:stdin 关闭后等在途帧写完再退出(管道喧行即关的场景,响应不得被 exit 竞态吞掉)。

import { createInterface } from 'node:readline'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createNativeKernelApp } from '../durable/kernel-native.ts'
import { nativeAssistant } from '../host/native-agents.ts'

export interface ControlServerHandles {
  close(): Promise<void>
  /** 无在途帧时为 true(退出纪律用) */
  isIdle(): boolean
  /** 注册空闲回调(inflight 归零时触发一次) */
  onIdle(cb: () => void): void
}

/** 把内核的 ControlRpc 接到任意「读行/写行」通道(CLI stdin/stdout;测试可注入内存桥) */
export async function runControlServer(io: { readLine: (handler: (line: string) => void) => void; writeLine: (line: string) => void }, hooks?: { onIdle?: () => void }): Promise<ControlServerHandles> {
  const stateDir = process.env.PI_KERNEL_STATE_DIR ?? '.pi-kernel-control-state'
  const baseUrl = process.env.AGENT_MODEL_BASE_URL
  const model = process.env.AGENT_MODEL_NAME
  const apiKey = process.env.AGENT_MODEL_API_KEY

  const kernel = await createNativeKernelApp({
    stateDir,
    agents: [nativeAssistant],
    ...(baseUrl && model ? { model: { baseUrl, model, ...(apiKey ? { apiKey } : {}) } } : {}),
  })
  if (!kernel.control) throw new Error('控制服务未装配(agents 清单为空?)')
  await kernel.app.root.configure({ instructions: nativeAssistant.systemPrompt }, BACKGROUND_CONTEXT)

  let inflight = 0
  let idleCb: (() => void) | null = null
  io.readLine((line) => {
    inflight++
    void (async () => {
      const resp = await kernel.control!.rpc.handleLine(line)
      io.writeLine(JSON.stringify(resp))
    })()
      .catch((error) => {
        // 帧外异常也必须以协议帧回执(否则客户端会挂等)
        io.writeLine(JSON.stringify({ id: null, ok: false, error: `control-server 内部错误:${String(error)}` }))
      })
      .finally(() => {
        inflight--
        if (inflight === 0) {
          const cb = idleCb
          idleCb = null
          hooks?.onIdle?.()
          cb?.()
        }
      })
  })

  return {
    async close() {
      await kernel.close()
    },
    isIdle: () => inflight === 0,
    onIdle(cb) {
      if (inflight === 0) cb()
      else idleCb = cb
    },
  }
}

async function main(): Promise<void> {
  const rl = createInterface({ input: process.stdin, terminal: false })
  // 启动期缓冲:客户端可能在内核就绪前就写行(readline 不为晚到的监听者缓存,行会丢)—— 0 时刻接住,就绪后补投
  const pending: string[] = []
  rl.on('line', (line) => pending.push(line))
  const server = await runControlServer(
    {
      readLine: (handler) => {
        rl.removeAllListeners('line')
        rl.on('line', (line) => line.trim() && handler(line))
        for (const l of pending.splice(0)) {
          if (l.trim()) handler(l)
        }
      },
      writeLine: (line) => process.stdout.write(`${line}\n`),
    },
  )
  process.stderr.write(`control-server ready(agents=1,model=${process.env.AGENT_MODEL_NAME ?? 'faux'})\n`)
  rl.on('close', () => {
    const finish = (): void => {
      void server
        .close()
        .catch(() => undefined)
        .then(() => process.exit(0))
    }
    if (server.isIdle()) finish()
    else server.onIdle(finish)
  })
}

// 入口守卫:jiti 直跑时脚本路径在 argv[2](jiti-cli 为 argv[1]),node 直跑 TS 语境则在 argv[1] —— 两者都认
const invokedAsControlMain = process.argv
  .slice(1)
  .some((a) => a.replaceAll('\\', '/').endsWith('cli/control-main.ts'))
if (invokedAsControlMain) {
  main().catch((error) => {
    process.stderr.write(`[fatal] ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
    process.exit(1)
  })
}
