// test/selftest-knowledge.ts — 知识包底座自测（加载/版本/完整性/检索/读取/只读工具）
// 运行：npx jiti test/selftest-knowledge.ts
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createKnowledgeRuntime } from '../durable/knowledge-pack.ts'

const root = mkdtempSync(join(tmpdir(), 'pi-kernel-knowledge-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}
function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function makePack(id: string, version: string, entries: Array<{ id: string; title: string; tags: string[]; file: string; content: string; sha256?: string }>) {
  const dir = join(root, id)
  mkdirSync(dir, { recursive: true })
  for (const entry of entries) writeFileSync(join(dir, entry.file), entry.content, 'utf8')
  writeFileSync(
    join(dir, 'pack.json'),
    JSON.stringify({
      id,
      name: `${id} 知识包`,
      version,
      updatedAt: '2026-10-23',
      entries: entries.map(({ content: _content, ...rest }) => rest),
    }),
    'utf8',
  )
}

function main(): void {
  const a = '询盘 48 小时内必须回复，超时进入询盘超时异常。'
  const b = '报价要素：单价、MOQ、交期、贸易术语。'
  makePack('mic', '1.0.0', [
    { id: 'sla', title: '询盘 SLA', tags: ['询盘', 'SLA'], file: 'sla.md', content: a, sha256: sha(a) },
    { id: 'quote', title: '报价要素', tags: ['报价'], file: 'quote.md', content: b },
  ])
  const wrong = '正文与清单不一致'
  makePack('broken', '0.9.0', [
    { id: 'x', title: '坏校验', tags: [], file: 'x.md', content: wrong, sha256: sha('另一份内容') },
  ])

  const runtime = createKnowledgeRuntime({ dirs: [join(root, 'mic'), join(root, 'broken'), join(root, 'missing')] })
  const packs = runtime.packs()
  ok(packs.length === 2, `应加载 2 个知识包，实际 ${packs.length}`)
  ok(packs.find((p) => p.id === 'mic')?.version === '1.0.0', '版本应从 manifest 读取')
  ok(packs.find((p) => p.id === 'mic')?.integrity === 'ok', '校验正确的包 integrity=ok')
  ok(packs.find((p) => p.id === 'broken')?.integrity === 'mismatch', '校验不一致应标记 mismatch')

  ok(runtime.list().length === 3, 'list 应返回全部条目')
  ok(runtime.list('mic').length === 2, 'list(packId) 应过滤')

  const hits = runtime.search('询盘')
  ok(hits.length >= 1 && hits[0]!.packId === 'mic' && hits[0]!.id === 'sla', '检索应命中询盘条目')
  ok(hits[0]!.snippet.includes('48 小时'), '命中片段应含正文上下文')
  ok(runtime.search('不存在的词').length === 0, '未命中应返回空')

  const entry = runtime.read('mic', 'sla')
  ok(entry?.content === a, 'read 应返回全文')
  ok(runtime.read('mic', 'nope') === undefined, '不存在条目返回 undefined')

  const toolNames = ((runtime.extension as unknown as { tools?: Array<{ name: string }> }).tools ?? []).map((tool) => tool.name)
  ok(toolNames.length === 3, '应注册 3 个只读工具')
  ok(toolNames.includes('knowledge_list') && toolNames.includes('knowledge_search') && toolNames.includes('knowledge_read'), '工具名应匹配')

  // 重新加载
  runtime.reload()
  ok(runtime.packs().length === 2, 'reload 后仍为 2 个包')

  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-knowledge: ${passed} 项断言全部通过`)
}

main()
