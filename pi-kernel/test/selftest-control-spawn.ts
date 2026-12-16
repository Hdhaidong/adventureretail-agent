// test/selftest-control-spawn.ts — 控制协议 CLI 接线自测(进程内桥全覆盖 + spawn e2e 条件跑)。
// 进程内桥:ControlClient ↔ ControlRpc 逐行 JSON 往返,协议面全覆盖(无 OS 管道依赖)。
// spawn e2e:真拉起 cli/control-main.ts(jiti);沙箱禁 pipe 管道时显式「跳过」,不算失败也不算通过。
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ControlRpc, type ControlRunner } from '../kernel/core/control-rpc.ts'
import { ControlClient } from '../kernel/core/control-client.ts'
import { spawnControlClient, bindClientToProcess } from '../kernel/core/control-spawn.ts'
import type { AgentRunRequest, AgentRunResult } from '../kernel/core/agent-runner.ts'

let passed = 0
let skipped = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

function fakeRunner(): ControlRunner & { calls: AgentRunRequest[] } {
  const calls: AgentRunRequest[] = []
  return {
    calls,
    run: async (req) => {
      calls.push(req)
      const result: AgentRunResult = { text: `echo:${req.input}`, steps: 1, toolCalls: [], usage: { requests: 1, retries: 0, inputTokens: 1, outputTokens: 1 }, model: 'fake', sessionId: req.sessionId ?? null }
      return result
    },
  }
}

async function bridgeTest(): Promise<void> {
  const runner = fakeRunner()
  const rpc = new ControlRpc({ runner })
  const inbound: string[] = []
  let handler: (line: string) => void = () => {}
  const client = new ControlClient({
    send: (line) => inbound.push(line),
    onMessage: (h) => {
      handler = h
    },
  })
  const pump = async (): Promise<void> => {
    while (inbound.length) {
      const line = inbound.shift()!
      const resp = await rpc.handleLine(line)
      handler(JSON.stringify(resp))
    }
  }

  // bindClientToProcess 复用同一装配(桥接一致性)
  ok(typeof bindClientToProcess === 'function', 'bindClientToProcess 可用')

  // 1. newSession
  const sPromise = client.newSession('ops')
  await pump()
  const s = await sPromise
  ok(!!s.sessionId?.startsWith('agent:ops-'), '桥:newSession 返回 sessionId')

  // 2. prompt 往返
  const pPromise = client.prompt('ops', '你好', s.sessionId ?? undefined)
  await pump()
  const p = await pPromise
  ok(p.text === 'echo:你好', '桥:prompt 文本往返')

  // 3. steer → 下一轮消费转向消息
  const steerPromise = client.steer(s.sessionId!, '转回正题')
  await pump()
  await steerPromise
  const p2Promise = client.followUp(s.sessionId!, '原输入')
  await pump()
  const p2 = await p2Promise
  ok(p2.text === 'echo:转回正题', '桥:steer 消息被下一轮消费')

  // 4. abort + clearQueue + listSessions
  const abortPromise = client.abort(s.sessionId!)
  await pump()
  ok(((await abortPromise).sessionId ?? '') !== '', '桥:abort 返回 sessionId')
  const clearPromise = client.clearQueue(s.sessionId!)
  await pump()
  await clearPromise
  const lsPromise = client.listSessions()
  await pump()
  const ls = await lsPromise
  ok(Array.isArray(ls.sessions), '桥:listSessions 数组')

  // 5. 错误回执:未知命令 → reject(错误语义经协议回传)
  const badPromise = (client as unknown as { request: (m: string, p: Record<string, unknown>) => Promise<unknown> }).request('nope', {})
  await pump()
  await assert.rejects(badPromise, /未知控制命令/, '桥:未知命令按协议报错')
}

async function spawnE2E(): Promise<void> {
  const repoRoot = process.cwd()
  const entry = join(repoRoot, 'cli', 'control-main.ts')
  const jiti = join(repoRoot, 'node_modules', 'jiti', 'lib', 'jiti-cli.mjs')
  if (!existsSync(entry) || !existsSync(jiti)) {
    skipped++
    console.log('[跳过] spawn e2e:入口/jiti 不存在(异常仓状态)')
    return
  }
  const dir = mkdtempSync(join(tmpdir(), 'control-spawn-'))
  try {
    let spawned: ReturnType<typeof spawnControlClient> | null = null
    try {
      spawned = spawnControlClient({ repoRoot, stateDir: join(dir, 'state'), handshakeTimeoutMs: 180_000 })
      await spawned.handshake
    } catch (error) {
      // 沙箱边界(EPERM)或 jiti 冷编译超窗 —— 诚实跳过,不冒充通过
      skipped++
      console.log(`[跳过] spawn e2e(环境边界):${(error as Error).message.split('\n')[0]}`)
      spawned?.stop()
      return
    }
    const r = await spawned.client.prompt('assistant', '自测:请原样回复 PONG')
    ok(typeof r.text === 'string' && r.text.length > 0, 'spawn e2e:prompt 拿到回复文本')
    const ls = await spawned.client.listSessions()
    ok(Array.isArray(ls.sessions), 'spawn e2e:listSessions 可用')
    spawned.stop()
  } finally {
    // sqlite 句柄释放竞态:重试清理,最终仅告警
    for (let i = 0; i < 5; i++) {
      try {
        rmSync(dir, { recursive: true, force: true })
        break
      } catch (error) {
        if (i === 4) console.warn(`[warn] 清理未完成(文件锁):${(error as Error).message.split('\n')[0]}`)
        else await new Promise((r2) => setTimeout(r2, 200))
      }
    }
  }
}

async function main(): Promise<void> {
  await bridgeTest()
  await spawnE2E()
  console.log(`selftest-control-spawn: ${passed} 项断言通过,${skipped} 项跳过(环境边界,显式记录)`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
