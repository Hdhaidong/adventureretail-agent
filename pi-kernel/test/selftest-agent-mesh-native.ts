// test/selftest-agent-mesh-native.ts — Agent Mesh durable native 自测（delegate 治理规则 + 花费 rollup + 重开回读）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeAgentMesh } from '../durable/agent-mesh-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'mesh-native-'))
  const app = await createDurableApp({ stateDir: join(dir, 'state') })
  const mesh = createNativeAgentMesh(app.harness)

  // 1. 正常委派(宿主直发 depth=0 → 子 depth=1)
  const d1 = await mesh.delegate({ parentId: 'director', childId: 'researcher', parentDepth: 0, autonomyParent: 'draft', autonomyChild: 'draft', task: '调研' })
  ok(d1.id.startsWith('dlg-') && d1.depth === 1, '委派应成功且子深度=父+1')

  // 2. 一层嵌套刹车:子(depth=1)不可再委派
  await mesh.delegate({ parentId: 'researcher', childId: 'sub', parentDepth: 1, autonomyParent: 'draft', autonomyChild: 'draft', task: 'x' }).then(
    () => ok(false, '一层嵌套刹车应拒绝'),
    (e: Error) => ok(e.message.includes('嵌套'), '一层嵌套刹车应拒绝'),
  )

  // 3. 自治单调性:子自治不得高于父
  await mesh.delegate({ parentId: 'observer', childId: 'actor', parentDepth: 0, autonomyParent: 'observe', autonomyChild: 'act', task: 'x' }).then(
    () => ok(false, '自治单调性应拒绝'),
    (e: Error) => ok(e.message.includes('单调'), '自治单调性应拒绝'),
  )

  // 4. 花费 rollup:子花费计入父
  await mesh.recordSpend(d1.id, 100)
  await mesh.recordSpend(d1.id, 50)
  ok((await mesh.spendOf('director')) === 150, '子花费应 rollup 到父')

  // 5. 持久化:重开回读
  const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
  const mesh2 = createNativeAgentMesh(app2.harness)
  ok((await mesh2.list()).length === 1, '重开应回读委派账本(defineDoc)')
  ok((await mesh2.spendOf('director')) === 150, '重开后花费应保留')

  await app2.close()
  await app.close()
  rmSync(dir, { recursive: true, force: true })
  console.log(`selftest-agent-mesh-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
