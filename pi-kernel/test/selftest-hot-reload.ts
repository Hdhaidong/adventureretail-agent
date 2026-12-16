// test/selftest-hot-reload.ts — P0-① 扩展热加载 + 契约自测（fingerprint / checkCompatible / HotHost register·reload·get）
import assert from 'node:assert/strict'
import { checkCompatible, fingerprint, type FacetContract } from '../kernel/core/plugin-contract.ts'
import { HotHost } from '../kernel/core/hot-reload.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // 1. fingerprint：同契约同指纹 / 版本不同指纹不同
  const c1: FacetContract = { name: 'a', version: '1.0.0', provides: ['x', 'y'] }
  const c1b: FacetContract = { name: 'a', version: '1.0.0', provides: ['x', 'y'] }
  const c1c: FacetContract = { name: 'a', version: '1.1.0', provides: ['x', 'y'] }
  ok(fingerprint(c1) === fingerprint(c1b), '同契约应同指纹')
  ok(fingerprint(c1) !== fingerprint(c1c), '版本不同应不同指纹')

  // 2. checkCompatible：新增 facet 兼容 / 丢失 facet 不兼容 / 改名不兼容
  ok(checkCompatible(c1, { name: 'a', version: '1.1.0', provides: ['x', 'y', 'z'] }).ok, '新增 facet 应兼容')
  ok(!checkCompatible(c1, { name: 'a', version: '2.0.0', provides: ['x'] }).ok, '丢失 facet 应不兼容')
  ok(!checkCompatible(c1, { name: 'b', version: '1.0.0', provides: ['x', 'y'] }).ok, '改名应不兼容')

  // 3. HotHost register + get + list
  const host = new HotHost()
  host.register('a', { v: 1 }, c1)
  ok(host.get<{ v: number }>('a')?.v === 1, 'register 后 get 应返回 exports')
  ok(host.list().length === 1, 'list 应含 1 个插件')

  // 4. reload 兼容：换入新 exports + 版本更新
  const host2 = new HotHost({
    loader: async () => ({ exports: { v: 2 }, contract: { name: 'a', version: '1.1.0', provides: ['x', 'y', 'z'] } }),
  })
  host2.register('a', { v: 1 }, c1)
  const r1 = await host2.reload('a')
  ok(r1.ok, '兼容重载应 ok')
  ok(host2.get<{ v: number }>('a')?.v === 2, '重载后应换入新 exports')
  ok(host2.contract('a')?.version === '1.1.0', '重载后契约版本应更新')

  // 5. reload 不兼容（丢 facet）：拒绝 + 保留旧版
  const host3 = new HotHost({
    loader: async () => ({ exports: { v: 99 }, contract: { name: 'a', version: '2.0.0', provides: ['x'] } }),
  })
  host3.register('a', { v: 1 }, c1)
  const r2 = await host3.reload('a')
  ok(!r2.ok && (r2.reason ?? '').includes('丢失'), '丢 facet 的重载应拒绝')
  ok(host3.get<{ v: number }>('a')?.v === 1, '拒绝后应保留旧 exports')

  // 6. 未注入 loader → 诚实降级
  const host4 = new HotHost()
  host4.register('a', { v: 1 }, c1)
  const r3 = await host4.reload('a')
  ok(!r3.ok && (r3.reason ?? '').includes('loader'), '未注入 loader 应诚实降级')

  // 7. 未注册插件 reload 报错
  const r4 = await host4.reload('nope')
  ok(!r4.ok, '未注册插件 reload 应报错')

  console.log(`selftest-hot-reload: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
