// test/tmp-sqlite-conformance.ts — M0 验收:官方 storage-conformance 跑 sqlite 后端。
// 运行:npx jiti test/tmp-sqlite-conformance.ts
// 结论落 docs/migration-pidurable-native-v2-20261028.md(M0 地基替换前置检查)。

import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createStorageConformance } from '@earendil-works/pi-durable/testing'
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node'

// node:assert 没有的 partialDeepEqual:期望值是实际值的子集(递归)。
function partialDeepEqual(actual: unknown, expected: unknown, message?: string): void {
  const where = message ? ` (${message})` : ''
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `expected array${where}`)
    assert.ok(
      actual.length >= expected.length,
      `expected length >= ${expected.length}, got ${actual.length}${where}`,
    )
    for (let i = 0; i < expected.length; i++) partialDeepEqual(actual[i], expected[i], message)
    return
  }
  if (expected !== null && typeof expected === 'object') {
    assert.ok(actual !== null && typeof actual === 'object', `expected object${where}`)
    for (const [key, value] of Object.entries(expected)) {
      assert.ok(key in (actual as Record<string, unknown>), `missing key "${key}"${where}`)
      partialDeepEqual((actual as Record<string, unknown>)[key], value, message)
    }
    return
  }
  if (message === undefined) assert.deepStrictEqual(actual, expected)
  else assert.deepStrictEqual(actual, expected, message)
}

let seq = 0
const dir = mkdtempSync(join(tmpdir(), 'pi-sqlite-conf-'))
const cases = createStorageConformance({
  assertions: {
    ok: (value, message) => {
      if (message === undefined) assert.ok(value)
      else assert.ok(value, message)
    },
    strictEqual: (actual, expected) => assert.strictEqual(actual, expected),
    deepEqual: (actual, expected) => assert.deepStrictEqual(actual, expected),
    partialDeepEqual,
    greaterThan: (actual, expected) => assert.ok(actual > expected),
    rejects: (operation, messageIncludes) =>
      assert.rejects(operation, (error: unknown) => String(error).includes(messageIncludes)),
  },
  withStorage: async (use) => {
    const storage = await openNodeSqliteStorage(join(dir, `case-${++seq}.sqlite`))
    try {
      await use(storage)
    } finally {
      await storage.close(BACKGROUND_CONTEXT)
    }
  },
})

let failed = 0
for (const testCase of cases) {
  try {
    await testCase.run()
    console.log(`PASS ${testCase.name}`)
  } catch (error) {
    failed++
    console.log(`FAIL ${testCase.name}: ${error}`)
  }
}
rmSync(dir, { recursive: true, force: true })
if (failed > 0) {
  console.log(`${failed}/${cases.length} storage-conformance cases FAILED (sqlite)`)
  process.exit(1)
}
console.log(`All ${cases.length} storage-conformance cases passed (sqlite backend)`)
