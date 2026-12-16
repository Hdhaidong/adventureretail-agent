// test/selftest-workflow-native.ts — 流程引擎自测（声明式状态机:合法迁移/非法拒绝/终态 finished/历史回放/重开回读）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeWorkflow } from '../durable/workflow-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

const ORDER = {
  name: 'order',
  states: ['pending', 'paid', 'shipped', 'done', 'cancelled'],
  initial: 'pending',
  transitions: [
    { from: 'pending', to: 'paid', label: '支付' },
    { from: 'paid', to: 'shipped', label: '发货' },
    { from: 'shipped', to: 'done', label: '签收' },
    { from: 'pending', to: 'cancelled', label: '取消' },
  ],
  terminal: ['done', 'cancelled'],
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'wf-native-'))
  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  const wf = createNativeWorkflow(app.harness, [ORDER])

  // 1. 开启实例 → 初始态
  const inst = await wf.start('order')
  ok(inst.id.startsWith('wf-') && inst.current === 'pending', '实例应从初始态开始')

  // 2. 合法迁移链 + 历史回放
  await wf.transition(inst.id, 'paid')
  await wf.transition(inst.id, 'shipped')
  const fin = await wf.transition(inst.id, 'done')
  ok(fin.current === 'done' && fin.finished === true, '到达终态应置 finished')
  const got = await wf.get(inst.id)
  ok(got!.history.length === 3, '历史应留痕 3 步')
  ok(got!.history.map((h) => h.to).join(',') === 'paid,shipped,done', '历史可回放全程')

  // 3. 非法迁移拒绝
  const bad = await wf.start('order')
  await wf.transition(bad.id, 'cancelled')
  await wf.transition(bad.id, 'done').then(
    () => ok(false, '非法迁移应拒绝'),
    (e: Error) => ok(e.message.includes('非法迁移'), '非法迁移应拒绝'),
  )

  // 4. 未注册流程拒绝
  await wf.start('nope').then(
    () => ok(false, '未注册流程应拒绝'),
    (e: Error) => ok(e.message.includes('未注册'), '未注册流程应拒绝'),
  )

  // 5. 持久化:重开回读
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const wf2 = createNativeWorkflow(app2.harness, [ORDER])
  const got2 = await wf2.get(inst.id)
  ok(got2!.current === 'done' && got2!.history.length === 3, '重开应回读实例(defineDoc)')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-workflow-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
