// test/selftest-documents-native.ts — documents 模块自测(创建/修订历史/检索/持久化/删除)
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeDocuments } from '../durable/documents-native.ts'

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
  const dir = mkdtempSync(join(tmpdir(), 'documents-native-'))
  const stateDir = join(dir, 'state')
  try {
    const app = await createDurableApp({ stateDir })
    const docs = createNativeDocuments(app.harness)

    // ① 创建 → 读回
    const created = await docs.create('runbook/smtp', 'SMTP Runbook', '# 步骤\n1. 配 envRef', { tags: ['ops', 'runbook'] })
    ok(created.rev === 1 && created.title === 'SMTP Runbook', 'create 返回 rev1')
    const got = await docs.get('runbook/smtp')
    ok(got !== null && got.content.includes('envRef'), 'get 读回内容')

    // ② 重复创建拒绝
    await assert.rejects(() => docs.create('runbook/smtp', 'x', 'y'), /已存在/, '重复 create 应拒绝')

    // ③ 两次更新 → rev3 + 历史 2 版(上限内)
    await docs.update('runbook/smtp', '# 步骤\n1. 配 envRef\n2. draft-gate 走审批', { title: 'SMTP Runbook v2' })
    const latest = await docs.update('runbook/smtp', '# 步骤\n1. 配 envRef\n2. draft-gate 走审批\n3. 发信前人工过闸', { tags: ['ops'] })
    ok(latest.rev === 3, `更新两次后 rev=3(实际 ${latest.rev})`)
    ok(latest.history.length === 2, `历史应 2 版(实际 ${latest.history.length})`)
    ok(latest.history[0]!.rev === 1 && latest.history[0]!.content.includes('配 envRef'), '历史首版为 rev1 内容')

    // ④ 检索:标题/正文/标签
    const byTitle = await docs.search('Runbook')
    ok(byTitle.length === 1 && byTitle[0]!.id === 'runbook/smtp', '标题检索命中')
    const byContent = await docs.search('draft-gate')
    ok(byContent.length === 1 && byContent[0]!.snippet.includes('draft-gate'), '正文检索带片段')
    const byTag = await docs.search('runbook')
    ok(byTag.length >= 1, '标签检索命中')

    // ⑤ list 投影:字节数/版本
    const rows = await docs.list()
    ok(rows.length === 1 && rows[0]!.rev === 3 && rows[0]!.bytes > 0, 'list 元数据齐全')

    // ⑥ 持久化:重开 app 账本仍在
    const app2 = await createDurableApp({ stateDir })
    const docs2 = createNativeDocuments(app2.harness)
    const reopened = await docs2.get('runbook/smtp')
    ok(reopened !== null && reopened.rev === 3 && reopened.title === 'SMTP Runbook v2', '重开后 rev3 + 标题保留')
    ok(reopened!.history.length === 2, '重开后修订历史保留')
    await app2.close()

    // ⑦ 删除 + 未知语义
    ok((await docs.remove('runbook/smtp')) === true, 'remove 命中')
    ok((await docs.get('runbook/smtp')) === null, '删除后 get 为 null')
    ok((await docs.remove('nope')) === false, 'remove 未知返回 false')
    await assert.rejects(() => docs.update('nope', 'x'), /未知文档/, 'update 未知应拒绝')

    await app.close()
  } finally {
    await cleanup(dir)
  }
  console.log(`selftest-documents-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
