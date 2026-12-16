// test/selftest-node-loader.ts — 真实 nodeLoader 自测(ESM 缓存击穿 reload query + HotHost facet 依赖重绑 + 兼容门)。
// 夹具:临时 .mjs 插件,命名导出 contract;改写文件后 reload 应拿到新求值版本(query 击穿缓存)。
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HotHost } from '../kernel/core/hot-reload.ts'
import { createNodeLoader, nextBustToken, resolveModulePath } from '../kernel/core/node-loader.ts'
import type { FacetContract } from '../kernel/core/plugin-contract.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

const CONTRACT_V1 = { name: 'plug-a', version: '1.0.0', provides: ['facet-a'] } satisfies FacetContract

function writePlugin(path: string, version: string, provides: string[]): void {
  writeFileSync(
    path,
    `export const tag = ${JSON.stringify(version)}\nexport const contract = ${JSON.stringify({ name: 'plug-a', version, provides })}\n`,
    'utf8',
  )
}

async function main(): Promise<void> {
  ok(nextBustToken() !== nextBustToken(), '击穿 token 应递增唯一')
  ok(resolveModulePath('不存在-xyz', undefined) === null, '未知模块解析应 null')

  const dir = mkdtempSync(join(tmpdir(), 'node-loader-'))
  try {
    const pluginPath = join(dir, 'plug-a.mjs')
    writePlugin(pluginPath, '1.0.0', ['facet-a'])
    const loader = createNodeLoader({ root: dir })

    // ① 注册初始版本 → resolve 命中
    const host = new HotHost({ loader })
    host.register('plug-a', { tag: 'initial' }, { ...CONTRACT_V1, version: '0.0.0' })
    ok(host.resolve<{ tag?: string }>('facet-a')?.tag === 'initial', 'resolve 初始版本命中')

    // ② reload → 新求值模块;依赖重绑后 resolve 拿新导出(不持旧引用)
    const r1 = await host.reload('plug-a')
    ok(r1.ok === true && r1.contract?.version === '1.0.0', 'reload v1 兼容通过')
    ok(host.resolve<{ tag?: string }>('facet-a')?.tag === '1.0.0', '重绑后 resolve 指向新版本')

    // ③ ESM 缓存击穿:同一文件改内容,reload 必须拿到新值(query 击穿)
    writePlugin(pluginPath, '2.0.0', ['facet-a'])
    const r2 = await host.reload('plug-a')
    ok(r2.ok === true && r2.contract?.version === '2.0.0', 'reload v2 契约更新')
    ok(host.resolve<{ tag?: string }>('facet-a')?.tag === '2.0.0', '缓存击穿生效:拿到 v2 内容')

    // ④ 兼容门:新版本丢 facet → 拒绝且保留旧版(依赖不悬空)
    writePlugin(pluginPath, '3.0.0', [])
    const r3 = await host.reload('plug-a')
    ok(r3.ok === false && (r3.reason ?? '').includes('丢失对外 facet'), '丢 facet 应被兼容门拒绝')
    ok(host.resolve<{ tag?: string }>('facet-a')?.tag === '2.0.0', '拒绝后 resolve 仍指 v2(旧版保活)')

    // ⑤ dependentsOf:依赖方登记
    host.register('plug-b', {}, { name: 'plug-b', version: '1.0.0', provides: [], requires: ['facet-a'] })
    ok(host.dependentsOf('facet-a').includes('plug-b'), '依赖方应被索引')

    // ⑥ loader 未注入 → reload 诚实降级(回归)
    const bare = new HotHost({})
    bare.register('x', {}, { name: 'x', version: '1', provides: [] })
    const r6 = await bare.reload('x')
    ok(r6.ok === false && (r6.reason ?? '').includes('未注入 loader'), '无 loader 诚实降级')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  console.log(`selftest-node-loader: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
