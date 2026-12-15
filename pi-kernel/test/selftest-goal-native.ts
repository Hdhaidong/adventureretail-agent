// test/selftest-goal-native.ts — Goal 层自测（轮次推进/上限/block 3 轮策略/状态机/持久化）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeGoal } from '../durable/goal-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'goal-native-'))
  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  // minBlockedRounds=3 便于测试;maxRounds=5
  const goal = createNativeGoal(app.harness, { defaultMaxRounds: 5, minBlockedRounds: 3 })

  // 1. create
  const g = await goal.create('完成纯 pi-durable 单栈迁移', { maxRounds: 5 })
  ok(g.id.startsWith('goal-') && g.status === 'active' && g.roundsStarted === 0, 'create 应 active/0 轮')

  // 2. advance ×2:应继续
  const a1 = await goal.advance(g.id)
  ok(a1.shouldContinue === true && a1.goal.roundsStarted === 1, '第 1 轮应继续')
  const a2 = await goal.advance(g.id)
  ok(a2.shouldContinue === true && a2.goal.roundsStarted === 2, '第 2 轮应继续')

  // 3. blocked 策略:2 轮 < 3 → 拒绝
  await goal.markBlocked(g.id, '依赖未就绪').then(
    () => ok(false, '2 轮就 blocked 应拒绝'),
    (e: Error) => ok(e.message.includes('尚未持续'), '2 轮就 blocked 应拒绝(策略)'),
  )

  // 4. advance 到上限:第 5 轮后 shouldContinue=false
  await goal.advance(g.id)
  await goal.advance(g.id)
  const a5 = await goal.advance(g.id)
  ok(a5.goal.roundsStarted === 5 && a5.shouldContinue === false, '第 5 轮(上限)应不再续跑')

  // 5. 上限内 blocked:3 轮时才可 → 先重开一个 4 轮目标
  const g2 = await goal.create('第二个目标', { maxRounds: 10 })
  await goal.advance(g2.id)
  await goal.advance(g2.id)
  await goal.advance(g2.id)
  const blocked = await goal.markBlocked(g2.id, '外部依赖持续 3 轮未就绪')
  ok(blocked.status === 'blocked' && blocked.blockedReason!.includes('依赖'), '3 轮后 blocked 应接受')

  // 6. blocked 后不可 advance
  await goal.advance(g2.id).then(
    () => ok(false, 'blocked 后应拒绝续跑'),
    (e: Error) => ok(e.message.includes('非 active'), 'blocked 后应拒绝续跑'),
  )

  // 7. pause/resume/complete 状态机
  const g3 = await goal.create('第三个目标')
  await goal.pause(g3.id)
  await goal.advance(g3.id).then(
    () => ok(false, 'paused 应拒绝续跑'),
    (e: Error) => ok(e.message.includes('非 active'), 'paused 应拒绝续跑'),
  )
  const resumed = await goal.resume(g3.id)
  ok(resumed.status === 'active', 'resume 应回 active')
  const done = await goal.complete(g3.id)
  ok(done.status === 'complete', 'complete 应落终态')

  // 8. 持久化:重开回读
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const goal2 = createNativeGoal(app2.harness)
  const got2 = await goal2.get(g.id)
  ok(got2!.roundsStarted === 5 && got2!.status === 'active', '重开应回读轮次与状态(defineDoc)')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-goal-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
