// scripts/import-jsonl-to-sqlite.ts — M0 m0-5:旧 JSONL 存量一次性导入 sqlite 单库。
//
// 旧布局 <stateDir>/conversations/(main.jsonl + doc-N.jsonl sidecar)本身就是官方
// JsonlStorage 目录;JSONL 与 sqlite 两个后端实现同一 Storage 接口,故走 scan → commit
// 通道整体搬运:
//   - 表记录(conversation/entry/task/submission)逐条全量复制(含全部历史 entry);
//   - 文档按 current 物化值写入新 base(rewindable 文档的 asOf delta 历史不回放,
//     属快照迁移;entry 表历史完整保留,会话回放不受影响)。
// 单次 commit 原子落库;导入后逐表计数 + 逐文档 current 值比对校验。
//
// 用法: npx jiti scripts/import-jsonl-to-sqlite.ts <srcConversationsDir> <destSqlitePath>
import { strict as assert } from 'node:assert'
import { isDeepStrictEqual } from 'node:util'
import type { Context } from '@earendil-works/chord'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { openNodeJsonlStorage } from '@earendil-works/pi-durable/storage/jsonl/node'
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node'
import type {
  Cursor,
  DocumentId,
  DocumentRecord,
  EntryRecord,
  Page,
  StorageWrite,
} from '@earendil-works/pi-durable'

const ctx: Context = BACKGROUND_CONTEXT
const SCAN_LIMIT = 500

async function collectAll<Q, T>(
  scan: (query: Q, limit: number, cursor: Cursor | undefined, context: Context) => Promise<Page<T, Cursor>>,
  query: Q,
): Promise<T[]> {
  const items: T[] = []
  let cursor: Cursor | undefined
  do {
    const page = await scan(query, SCAN_LIMIT, cursor, ctx)
    items.push(...page.items)
    cursor = page.next
  } while (cursor)
  return items
}

async function main(): Promise<void> {
  const [srcDir, destPath] = process.argv.slice(2)
  if (!srcDir || !destPath) {
    console.error('用法: npx jiti scripts/import-jsonl-to-sqlite.ts <srcConversationsDir> <destSqlitePath>')
    process.exit(2)
  }

  const src = await openNodeJsonlStorage(srcDir, ctx)
  const dest = await openNodeSqliteStorage(destPath)
  try {
    const occupied = await dest.scanConversations({}, 1, undefined, ctx)
    if (occupied.items.length > 0) {
      throw new Error(`目标库非空(已存在会话 ${occupied.items[0].id}),拒绝导入;请给全新 sqlite 路径`)
    }

    const conversations = await collectAll(src.scanConversations.bind(src), {})
    const entries: EntryRecord[] = []
    for (const conversation of conversations) {
      entries.push(
        ...(await collectAll(src.scanEntries.bind(src), {
          conversationId: conversation.id,
          order: 'ascending',
        })),
      )
    }
    const tasks = await collectAll(src.scanTasks.bind(src), {})
    const submissions = await collectAll(src.scanSubmissions.bind(src), {})

    // 三种 scope 的 current 活文档 → 快照写入(document.create + 物化 base)。
    const scopes: DocumentRecord['scope'][] = [
      { kind: 'session' },
      ...conversations.map((c) => ({ kind: 'conversation' as const, conversationId: c.id })),
      ...tasks.map((t) => ({ kind: 'task' as const, taskId: t.id })),
    ]
    const documentWrites: StorageWrite[] = []
    const snapshot: { id: DocumentId; value: unknown }[] = []
    for (const scope of scopes) {
      const records = await collectAll(src.scanDocuments.bind(src), { scope, at: 'current' })
      for (const record of records) {
        const stored = await src.document(record.id, 'current', ctx)
        assert.ok(stored, `源文档 ${record.id}(${record.kind}) current 读取失败`)
        const { createdAt: _createdAt, retiredAt: _retiredAt, ...create } = record
        documentWrites.push({
          type: 'document.create',
          record: create,
          content: { version: stored.version, kind: 'base', value: stored.value },
        })
        snapshot.push({ id: record.id, value: stored.value })
      }
    }

    const writes: StorageWrite[] = [
      ...conversations.map((value) => ({ type: 'conversation' as const, value })),
      ...entries.map((value) => ({ type: 'entry' as const, value })),
      ...tasks.map((value) => ({ type: 'task' as const, value })),
      ...submissions.map((value) => ({ type: 'submission' as const, value })),
      ...documentWrites,
    ]
    const seq = await dest.commit(writes, ctx)

    // 回读校验:逐表计数一致 + 逐文档 current 值一致。
    const destConversations = await collectAll(dest.scanConversations.bind(dest), {})
    assert.strictEqual(destConversations.length, conversations.length, '会话计数不一致')
    const destEntries: EntryRecord[] = []
    for (const conversation of destConversations) {
      destEntries.push(
        ...(await collectAll(dest.scanEntries.bind(dest), {
          conversationId: conversation.id,
          order: 'ascending',
        })),
      )
    }
    assert.strictEqual(destEntries.length, entries.length, 'entry 计数不一致')
    assert.strictEqual((await collectAll(dest.scanTasks.bind(dest), {})).length, tasks.length, 'task 计数不一致')
    assert.strictEqual(
      (await collectAll(dest.scanSubmissions.bind(dest), {})).length,
      submissions.length,
      'submission 计数不一致',
    )
    for (const snap of snapshot) {
      const stored = await dest.document(snap.id, 'current', ctx)
      assert.ok(stored, `目标文档 ${snap.id} 回读失败`)
      assert.ok(isDeepStrictEqual(stored.value, snap.value), `文档 ${snap.id} current 值不一致`)
    }

    console.log(
      `导入完成: ${conversations.length} 会话 / ${entries.length} entry / ${tasks.length} task / ` +
        `${submissions.length} submission / ${documentWrites.length} 文档;单次 commit seq=${seq}`,
    )
    console.log(`  源(JSONL): ${srcDir}`)
    console.log(`  目标(sqlite): ${destPath}`)
  } finally {
    await src.close(ctx)
    await dest.close(ctx)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
