// test/selftest-artifacts-native.ts — artifacts 模块自测(落盘/sha256/读回/截断/完整性校验/持久化/路径监狱)
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeArtifacts } from '../durable/artifacts-native.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

/** Windows 下 sqlite 句柄释放有竞态:清理带重试,最终失败仅告警(不假败) */
async function cleanup(path: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    try {
      rmSync(path, { recursive: true, force: true })
      return
    } catch (error) {
      if (i === 4) {
        console.warn(`[warn] 清理未完成(文件锁):${(error as Error).message.split('\n')[0]}`)
        return
      }
      await new Promise((r) => setTimeout(r, 200))
    }
  }
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'artifacts-native-'))
  const stateDir = join(dir, 'state')
  try {
    const app = await createDurableApp({ stateDir })
    const arts = createNativeArtifacts(app.harness, { stateDir })

    // ① 文本产物:落盘 + sha256 台账
    const text = '# 周报\n- 本周上架 12 SKU'
    const rec = await arts.putText('weekly-report.md', text, { producedBy: 'ops-agent', taskRef: 'task-42' })
    ok(rec.kind === 'text' && rec.bytes === Buffer.byteLength(text, 'utf8'), 'putText 字节数对账')
    ok(/^[0-9a-f]{64}$/.test(rec.sha256), 'sha256 为 64 位 hex')
    const onDisk = join(stateDir, 'artifacts', rec.file)
    ok(existsSync(onDisk), '产物文件应落 artifacts 目录')

    // ② 读回全文
    const full = await arts.get(rec.id, { withText: true })
    ok(full?.text === text, '读回全文一致')

    // ③ 超限截断诚实标注
    const big = await arts.putText('big.txt', 'x'.repeat(9000))
    const truncated = await arts.get(big.id, { withText: true })
    ok(truncated?.truncated === true && (truncated.text ?? '').length === 8000, '超 8KB 截断且标注')

    // ④ 文件产物:从源路径复制
    const src = join(dir, 'src-listing.csv')
    writeFileSync(src, 'sku,qty\nA-1,3\n', 'utf8')
    const fileRec = await arts.putFile('listing.csv', src, { contentType: 'text/csv' })
    ok(fileRec.kind === 'file' && fileRec.bytes === 14, 'putFile 复制并记账')

    // ⑤ 完整性校验:干净 ok;外部篡改后 sha256 漂移可发现
    const v1 = await arts.verify(rec.id)
    ok(v1.ok === true, '未篡改 verify ok')
    const target = join(stateDir, 'artifacts', rec.file)
    writeFileSync(target, '# 周报\n- 被外部改动', 'utf8')
    const v2 = await arts.verify(rec.id)
    ok(v2.ok === false && (v2.reason ?? '').includes('sha256'), `篡改后 verify 应报漂移(实际 ${v2.reason})`)

    // ⑥ 路径监狱:穿越段被 basename 剥除(中和),非法字符拒绝
    const neutralized = await arts.putText('../evil.txt', 'x')
    ok(neutralized.name === 'evil.txt', `穿越段应被剥除(实际 ${neutralized.name})`)
    const neutralized2 = await arts.putText('a\\b.txt', 'y')
    ok(neutralized2.name === 'b.txt', '子路径段应被剥除')
    await assert.rejects(() => arts.putText('bad name.txt', 'x'), /非法/, '含空格等非法字符应拒绝')
    await assert.rejects(() => arts.putText('', 'x'), /非法|不能/, '空名应拒绝')

    // ⑦ 台账与持久化(⑥ 的两个中和产物计入)
    const rows = await arts.list()
    ok(rows.length === 5, `台账应 5 条(实际 ${rows.length})`)
    const app2 = await createDurableApp({ stateDir })
    const arts2 = createNativeArtifacts(app2.harness, { stateDir })
    const reopened = await arts2.list()
    ok(reopened.length === 5, '重开后台账保留')
    const reopenedRec = await arts2.get(rec.id)
    ok(reopenedRec !== null && reopenedRec.producedBy === 'ops-agent', '元数据保留')
    await app2.close()

    // ⑧ 删除:台账 + 盘上同清
    ok((await arts.remove(big.id)) === true, 'remove 命中')
    ok(!existsSync(join(stateDir, 'artifacts', big.file)), 'remove 后盘上文件删除')
    ok((await arts.remove(big.id)) === false, '重复 remove 返回 false')

    await app.close()
  } finally {
    await cleanup(dir)
  }
  console.log(`selftest-artifacts-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
