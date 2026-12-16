// kernel/core/control-spawn.ts — spawnControlClient:拉起 cli/control-main.ts 子进程,管道双工接 ControlClient。
// 生产语义:stdio pipe(协议帧管道);jiti 直跑 TS(与仓内运行方式一致);ready = list_sessions 握手成功。
// 返回 { client, child, handshake, stop }:
//   client    — ControlClient(类型化 prompt/steer/abort/clear_queue/new_session/follow_up/list_sessions)
//   child     — 子进程句柄(abort 语义交上层)
//   handshake — 握手 Promise(resolve=协议通;reject=spawn 失败/超时,含 EPERM 沙箱边界的诚实降级)
//   stop()    — 关 stdin 等子进程自然退出,必要时 kill

import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { ControlClient, type ControlClientOptions, type ControlClientResult } from './control-client.ts'

export interface SpawnControlOptions {
  /** pi-kernel 仓根(含 cli/control-main.ts 与 node_modules/jiti) */
  repoRoot: string
  stateDir: string
  /** BYO 模型(经 env 传给子进程,与 agent-native-main 同口径);缺省 faux */
  model?: { baseUrl: string; name: string; apiKey?: string }
  /** 环境变量透传(缺省继承 process.env) */
  env?: NodeJS.ProcessEnv
  /** 握手超时(毫秒,默认 30s;jiti 冷启慢) */
  handshakeTimeoutMs?: number
  /** jiti 入口覆盖(缺省 <repoRoot>/node_modules/jiti/lib/jiti-cli.mjs) */
  jitiPath?: string
}

export interface SpawnedControlClient {
  client: ControlClient
  child: ReturnType<typeof spawn>
  handshake: Promise<void>
  stop(): void
}

/** 把 ControlClient 绑到子进程 stdin/stdout 的管道装配(独立导出,便于测试桥接) */
export function bindClientToProcess(io: {
  send: (line: string) => void
  onMessage: (handler: (line: string) => void) => void
}): ControlClient {
  const opts: ControlClientOptions = { send: io.send, onMessage: io.onMessage }
  return new ControlClient(opts)
}

export function spawnControlClient(opts: SpawnControlOptions): SpawnedControlClient {
  const entry = join(opts.repoRoot.replaceAll('\\', '/'), 'cli', 'control-main.ts')
  if (!existsSync(entry)) throw new Error(`control 入口不存在:${entry}`)
  const jiti = opts.jitiPath ?? join(opts.repoRoot.replaceAll('\\', '/'), 'node_modules', 'jiti', 'lib', 'jiti-cli.mjs')
  if (!existsSync(jiti)) throw new Error(`jiti 不存在:${jiti}`)

  const env: NodeJS.ProcessEnv = {
    ...(opts.env ?? process.env),
    PI_KERNEL_STATE_DIR: opts.stateDir,
    ...(opts.model ? { AGENT_MODEL_BASE_URL: opts.model.baseUrl, AGENT_MODEL_NAME: opts.model.name, ...(opts.model.apiKey ? { AGENT_MODEL_API_KEY: opts.model.apiKey } : {}) } : {}),
  }

  const child = spawn(process.execPath, [jiti, entry], { cwd: opts.repoRoot, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  child.stdout!.setEncoding('utf8')
  child.stderr!.setEncoding('utf8')
  child.stderr!.on('data', (chunk: string) => process.stderr.write(`[control-server] ${chunk}`))

  let buffer = ''
  const client = bindClientToProcess({
    send: (line) => child.stdin!.write(`${line}\n`),
    onMessage: (handler) => {
      child.stdout!.on('data', (chunk: string) => {
        buffer += chunk
        let idx = buffer.indexOf('\n')
        while (idx >= 0) {
          const line = buffer.slice(0, idx).trim()
          buffer = buffer.slice(idx + 1)
          if (line) handler(line)
          idx = buffer.indexOf('\n')
        }
      })
    },
  })

  const spawnError = new Promise<never>((_, reject) => {
    child.once('error', (error) => reject(new Error(`control-server spawn 失败(沙箱/环境边界?):${String(error)}`)))
  })

  const handshake = Promise.race([
    (async () => {
      const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`握手超时(${opts.handshakeTimeoutMs ?? 30_000}ms)`)), opts.handshakeTimeoutMs ?? 30_000))
      const probe = (async () => {
        // 握手:list_sessions 往返一帧即协议通
        let lastError: unknown = null
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const result: ControlClientResult = await client.listSessions()
            if (result.sessions !== undefined) return
          } catch (error) {
            lastError = error
          }
          await new Promise((r) => setTimeout(r, 500))
        }
        throw lastError ?? new Error('握手失败:list_sessions 无有效响应')
      })()
      return Promise.race([probe, timeout, spawnError])
    })(),
    spawnError,
  ])

  function stop(): void {
    try {
      child.stdin!.end()
    } catch {
      /* stdin 已关 */
    }
    setTimeout(() => {
      if (child.exitCode === null && !child.killed) child.kill()
    }, 3000).unref?.()
  }

  return { client, child, handshake, stop }
}
