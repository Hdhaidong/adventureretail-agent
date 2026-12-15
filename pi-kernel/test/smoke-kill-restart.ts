// test/smoke-kill-restart.ts — M5 端到端冒烟:submit → kill → 重开续跑 + requestId 幂等(PLAN-v3 §5.3)。
// 用法:npx jiti test/smoke-kill-restart.ts(主进程;victim 由内部 spawn 唤起,不手动运行)。
// 真模型:env AR_MODEL_BASE_URL / AR_MODEL_NAME / AR_MODEL_API_KEY;
//        缺省时若存在 DEEPSEEK_API_KEY 自动接 deepseek-flash;两者皆无则报错退出(faux 无编排会挂起)。
// 跑在 D:\Temp(沙箱外):npx jiti test/smoke-kill-restart.ts

import { spawn } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createDurableApp } from '../durable/app.ts'

const ctx = BACKGROUND_CONTEXT
const STATE_DIR = 'D:/Temp/pi-kernel-smoke-kill'
const MARKER = join(STATE_DIR, 'round1-done.json')
const ROUND1_ID = 'smoke-1'
const ROUND2_ID = 'smoke-2'

function modelFromEnv() {
  const baseUrl = process.env.AR_MODEL_BASE_URL
  const model = process.env.AR_MODEL_NAME
  const apiKey = process.env.AR_MODEL_API_KEY
  if (baseUrl && model) return { baseUrl, model, ...(apiKey ? { apiKey } : {}) }
  return undefined
}

// ---------------------------------------------------------------------------
// victim 子进程:第 1 轮正常完成 → 第 2 轮 admit(先落盘)后立刻 exit(1) 模拟崩溃
// ---------------------------------------------------------------------------
if (process.argv[2] === 'victim') {
  const app = await createDurableApp({ stateDir: STATE_DIR, model: modelFromEnv() })
  console.log(`[victim] open provider=${app.model.provider}/${app.model.modelId}`)
  // 第 1 轮:正常完成并写标记
  const sub1 = await app.root.submit(
    { type: 'input', content: '冒烟第 1 轮:请原样回复「第 1 轮完成」。', requestId: ROUND1_ID },
    ctx,
  )
  const done1 = await sub1.wait(ctx)
  assert.equal(done1.status, 'done')
  writeFileSync(MARKER, JSON.stringify({ round: 1, at: new Date().toISOString() }), 'utf8')
  console.log('[victim] round 1 settled & marker written')
  // 第 2 轮:admit 落盘后不等执行,立即崩溃退出(重开后续跑的验证对象)
  const sub2 = await app.root.submit(
    { type: 'input', content: '冒烟第 2 轮:请原样回复「第 2 轮完成」。', requestId: ROUND2_ID },
    ctx,
  )
  console.log(`[victim] round 2 admitted (id=${sub2.id}), crashing now — 不调用 close`)
  process.exit(1)
}

// ---------------------------------------------------------------------------
// 主进程
// ---------------------------------------------------------------------------
const env = { ...process.env }
let modelCfg = modelFromEnv()
if (!modelCfg && env.DEEPSEEK_API_KEY) {
  modelCfg = { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: env.DEEPSEEK_API_KEY }
  env.AR_MODEL_BASE_URL = modelCfg.baseUrl
  env.AR_MODEL_NAME = modelCfg.model
  env.AR_MODEL_API_KEY = modelCfg.apiKey
}
if (!modelCfg) {
  console.error('冒烟需要真模型:设置 AR_MODEL_BASE_URL/AR_MODEL_NAME(或 DEEPSEEK_API_KEY 自动接 deepseek-flash)。')
  process.exit(1)
}
console.log(`[main] model=${modelCfg.model} @ ${modelCfg.baseUrl}`)

rmSync(STATE_DIR, { recursive: true, force: true })
mkdirSync(STATE_DIR, { recursive: true })

const jitiBin = join(process.cwd(), 'node_modules', 'jiti', 'lib', 'jiti-cli.mjs')
const victim = spawn(process.execPath, [jitiBin, 'test/smoke-kill-restart.ts', 'victim'], {
  cwd: process.cwd(),
  env,
  stdio: 'inherit',
})
const crashCode: number | null = await new Promise((resolve) => victim.on('exit', resolve))
console.log(`[main] victim exited code=${crashCode}`)
assert.notEqual(crashCode, 0, 'victim 应以非零码退出(崩溃模拟)')
assert.ok(existsSync(MARKER), '第 1 轮完成标记应存在')

// 重开:同 stateDir → resume 恢复第 2 轮执行(与 victim 同一真模型,非 faux)
const app = await createDurableApp({ stateDir: STATE_DIR, model: modelCfg })
console.log(`[main] reopened provider=${app.model.provider}/${app.model.modelId}`)

async function countKinds(): Promise<{ users: number; assistants: number; kinds: string[] }> {
  const conv = await app.harness.conversation(app.root.id, ctx)
  assert.ok(conv, 'root 会话应恢复')
  const page = await conv.entries({ order: 'ascending' }, 100, undefined, ctx)
  const kinds = page.items.map((e) => e.kind)
  return {
    users: kinds.filter((k) => k === 'pi.user').length,
    assistants: kinds.filter((k) => k === 'pi.assistant').length,
    kinds,
  }
}

// 断言 1:崩溃后第 1 轮转录完整恢复
let stat = await countKinds()
assert.ok(stat.users >= 1 && stat.assistants >= 1, `重开后第 1 轮转录应完整:${stat.kinds.join(',')}`)

// 断言 2:resume 续跑第 2 轮直至完成(轮询,上限 120s)
const deadline = Date.now() + 120_000
while (Date.now() < deadline) {
  stat = await countKinds()
  if (stat.users >= 2 && stat.assistants >= 2) break
  await new Promise((r) => setTimeout(r, 1000))
}
assert.ok(stat.users >= 2 && stat.assistants >= 2, `第 2 轮应被 resume 续跑完成(users=${stat.users},assistants=${stat.assistants})`)
console.log(`[main] round 2 resumed & settled (users=${stat.users},assistants=${stat.assistants})`)

// 断言 3:requestId 幂等:重放 smoke-1 返回原 submission,不写新条目
const replay = await app.root.submit({ type: 'input', content: '重放(不应执行)', requestId: ROUND1_ID }, ctx)
const settled = await replay.wait(ctx)
assert.equal(settled.status, 'done')
stat = await countKinds()
assert.equal(stat.users, 2, `幂等重放不应新增 pi.user(实际 ${stat.users})`)
console.log('[main] requestId replay idempotent')

await app.close()
console.log(`\n冒烟通过:kill 重开续跑 + requestId 幂等(model=${app.model.provider}/${app.model.modelId})`)
