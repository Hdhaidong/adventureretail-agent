// test/selftest-agent-host-native.ts — Agent 宿主熔断 durable native 自测（pause/resume/isPaused + 重开回读）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeAgentHost } from '../durable/agent-host-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'agent-host-native-'))
  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  const host = createNativeAgentHost(app.harness)

  // 1. 缺省未暂停
  ok((await host.isPaused()) === false, '缺省应未暂停')

  // 2. pause → isPaused
  await host.pause('test')
  ok((await host.isPaused()) === true, 'pause 后应已暂停')

  // 3. 持久化：重开回读（熔断跨重启）
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const host2 = createNativeAgentHost(app2.harness)
  ok((await host2.isPaused()) === true, '重开应回读暂停状态(defineDoc)')

  // 4. resume → 解除
  await host2.resume('test')
  ok((await host2.isPaused()) === false, 'resume 后应解除熔断')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-agent-host-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
