// test/selftest-provider-discovery.ts — 供应商 env-key 自动发现自测(对齐 pi ai env-api-keys 语义)
import assert from 'node:assert/strict'
import { discoverEnvProviders, providerCatalog } from '../kernel/core/provider-discovery.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  // ① 命中:OpenAI 单 key + Google 经 GEMINI 别名 + Bedrock 'all' 双 key
  const env1 = {
    OPENAI_API_KEY: 'sk-test',
    GEMINI_API_KEY: 'g-test',
    AWS_ACCESS_KEY_ID: 'AKIA',
    AWS_SECRET_ACCESS_KEY: 'secret',
  }
  const s1 = discoverEnvProviders(env1)
  const ids1 = s1.discovered.map((d) => d.provider)
  ok(ids1.includes('openai') && ids1.includes('google') && ids1.includes('bedrock'), `命中应含 openai/google/bedrock(实际 ${ids1.join(',')})`)
  const openai = s1.discovered.find((d) => d.provider === 'openai')!
  ok(openai.baseUrl === 'https://api.openai.com/v1' && openai.defaultModel === 'gpt-4o-mini', 'openai 应带 baseUrl/缺省模型')
  const bedrock = s1.discovered.find((d) => d.provider === 'bedrock')!
  ok(bedrock.mode === 'all' && bedrock.envKeys!.length === 2, "bedrock 'all' 模式应报双 key")
  ok(s1.notConfigured.some((n) => n.provider === 'anthropic'), '未命中应诚实列 notConfigured')

  // ② Bedrock 缺伴 key → 不命中(进 notConfigured)
  const s2 = discoverEnvProviders({ AWS_ACCESS_KEY_ID: 'AKIA' })
  ok(!s2.discovered.some((d) => d.provider === 'bedrock'), "bedrock 缺伴 key 不应命中('all' 模式)")
  ok(s2.notConfigured.some((n) => n.provider === 'bedrock'), 'bedrock 缺 key 应进 notConfigured')

  // ③ 空 env:全部 notConfigured,零发现
  const s3 = discoverEnvProviders({})
  ok(s3.discovered.length === 0 && s3.notConfigured.length >= 10, '空 env 应零发现且全列提示')

  // ④ 目录快照:11 家 + 字段齐
  const catalog = providerCatalog()
  ok(catalog.length >= 11, `目录应 ≥11 家(实际 ${catalog.length})`)
  ok(catalog.every((c) => c.provider && c.label && c.envKeys.length > 0), '目录条目字段齐')

  console.log(`selftest-provider-discovery: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
