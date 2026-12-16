// test/selftest-hot-reload-native.ts — 热加载 durable native 自测（register/get/list + reload 兼容门）
import assert from 'node:assert/strict'
import { createNativeHotHost } from '../durable/hot-reload-native.ts'
import { checkCompatible, fingerprint, type FacetContract } from '../kernel/core/plugin-contract.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const c1: FacetContract = { name: 'a', version: '1.0.0', provides: ['x'] }

  // 1. register + get + list
  const host = createNativeHotHost()
  host.register('a', { v: 1 }, c1)
  ok(host.get<{ v: number }>('a')?.v === 1, 'register 后 get 应返回 exports')
  ok(host.list().length === 1 && host.list()[0]!.fingerprint === fingerprint(c1), 'list 应含契约与指纹')

  // 2. reload 兼容（新增 facet + 换 exports）
  const host2 = createNativeHotHost({
    loader: async () => ({ exports: { v: 2 }, contract: { name: 'a', version: '1.1.0', provides: ['x', 'y'] } }),
  })
  host2.register('a', { v: 1 }, c1)
  const r1 = await host2.reload('a')
  ok(r1.ok, '兼容重载应 ok')
  ok(host2.get<{ v: number }>('a')?.v === 2, '重载后应换入新 exports')

  // 3. reload 不兼容（丢 facet）→ 拒绝 + 保留旧版
  const host3 = createNativeHotHost({
    loader: async () => ({ exports: { v: 99 }, contract: { name: 'a', version: '2.0.0', provides: [] } }),
  })
  host3.register('a', { v: 1 }, c1)
  const r2 = await host3.reload('a')
  ok(!r2.ok && (r2.reason ?? '').includes('丢失'), '丢 facet 的重载应拒绝')
  ok(host3.get<{ v: number }>('a')?.v === 1, '拒绝后应保留旧 exports')

  // 4. checkCompatible 仍可用（复用契约）
  ok(checkCompatible(c1, { name: 'a', version: '1.1.0', provides: ['x', 'y'] }).ok, 'checkCompatible 兼容')

  console.log(`selftest-hot-reload-native: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
