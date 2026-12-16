// kernel/core/provider-discovery.ts — 多供应商 env-key 自动发现(对齐 pi ai 包 env-api-keys 语义:六家+扩展)。
// 零业务:只读 env 报告「谁可发现」;实际客户端创建仍走 BYO(app.ts)——发现 ≠ 连接。
// 诚实语义:mode 'any'(单 key 即可,缺省)与 'all'(全部 key 齐才算);未发现不伪装。

export interface DiscoveredProvider {
  provider: string
  label: string
  baseUrl?: string
  /** 命中的主 env key */
  envKey: string
  /** 建议缺省模型(OpenAI 兼容口径;Bedrock 类无通用缺省则缺省) */
  defaultModel?: string
  /** 'any'=任一 key 命中;'all'=keys 全命中(如 AWS 双 key) */
  mode?: 'any' | 'all'
  /** 'all' 模式下的伴随 key */
  envKeys?: string[]
}

interface ProviderSpec {
  provider: string
  label: string
  envKeys: string[]
  mode?: 'any' | 'all'
  baseUrl?: string
  defaultModel?: string
}

const REGISTRY: ProviderSpec[] = [
  { provider: 'openai', label: 'OpenAI', envKeys: ['OPENAI_API_KEY'], baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini' },
  { provider: 'anthropic', label: 'Anthropic', envKeys: ['ANTHROPIC_API_KEY'], baseUrl: 'https://api.anthropic.com/v1', defaultModel: 'claude-sonnet-4-20250514' },
  { provider: 'google', label: 'Google', envKeys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'], baseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-2.0-flash' },
  { provider: 'azure-openai', label: 'Azure OpenAI', envKeys: ['AZURE_OPENAI_API_KEY'], baseUrl: 'https://models.inference.ai.azure.com', defaultModel: 'gpt-4o-mini' },
  { provider: 'bedrock', label: 'AWS Bedrock', envKeys: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'], mode: 'all' },
  { provider: 'openrouter', label: 'OpenRouter', envKeys: ['OPENROUTER_API_KEY'], baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openrouter/auto' },
  { provider: 'mistral', label: 'Mistral', envKeys: ['MISTRAL_API_KEY'], baseUrl: 'https://api.mistral.ai/v1', defaultModel: 'mistral-large-latest' },
  { provider: 'groq', label: 'Groq', envKeys: ['GROQ_API_KEY'], baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile' },
  { provider: 'cerebras', label: 'Cerebras', envKeys: ['CEREBRAS_API_KEY'], baseUrl: 'https://api.cerebras.ai/v1', defaultModel: 'llama3.1-70b' },
  { provider: 'xai', label: 'xAI', envKeys: ['XAI_API_KEY', 'GROK_API_KEY'], baseUrl: 'https://api.x.ai/v1', defaultModel: 'grok-2-latest' },
  { provider: 'deepseek', label: 'DeepSeek', envKeys: ['DEEPSEEK_API_KEY'], baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
]

export interface EnvProviderScan {
  discovered: DiscoveredProvider[]
  /** 注册表中有定义但 env 未命中的(诚实列出,供面板/REPL 提示) */
  notConfigured: Array<{ provider: string; label: string; envKeys: string[] }>
}

/** 扫描 env:命中 = 主 key(mode any)或全 key(mode all)存在且非空 */
export function discoverEnvProviders(env: Record<string, string | undefined> = process.env, registry: ProviderSpec[] = REGISTRY): EnvProviderScan {
  const discovered: DiscoveredProvider[] = []
  const notConfigured: Array<{ provider: string; label: string; envKeys: string[] }> = []
  for (const spec of registry) {
    const present = spec.envKeys.filter((k) => typeof env[k] === 'string' && (env[k] as string).length > 0)
    const hit = spec.mode === 'all' ? present.length === spec.envKeys.length : present.length > 0
    if (hit) {
      discovered.push({
        provider: spec.provider,
        label: spec.label,
        ...(spec.baseUrl ? { baseUrl: spec.baseUrl } : {}),
        envKey: present[0]!,
        ...(spec.defaultModel ? { defaultModel: spec.defaultModel } : {}),
        ...(spec.mode ? { mode: spec.mode } : {}),
        ...(spec.mode === 'all' ? { envKeys: present } : {}),
      })
    } else {
      notConfigured.push({ provider: spec.provider, label: spec.label, envKeys: [...spec.envKeys] })
    }
  }
  return { discovered, notConfigured }
}

/** 注册表快照(面板/文档用;不读 env) */
export function providerCatalog(): Array<{ provider: string; label: string; envKeys: string[]; baseUrl?: string; defaultModel?: string }> {
  return REGISTRY.map((s) => ({
    provider: s.provider,
    label: s.label,
    envKeys: [...s.envKeys],
    ...(s.baseUrl ? { baseUrl: s.baseUrl } : {}),
    ...(s.defaultModel ? { defaultModel: s.defaultModel } : {}),
  }))
}
