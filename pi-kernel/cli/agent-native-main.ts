// cli/agent-native-main.ts — 纯 pi-durable agent REPL(M3-3 消费方切换:替代 cli/agent-main.ts 的 Cordis 装配)。
// 装配 = createNativeKernelApp(native 模块 + BYO 模型);对话 = durable 会话 root.submit + wait;
// 工具 = registry 内全部 native 工具(mail/mesh/experience/package/mcp/data_*)随会话可用。
// 零业务红线(2026-12-16):原生 REPL 只装配中性助手(host/native-agents.ts);
// 业务角色(20 角色)由业务层经 createNativeKernelApp({ agents }) 注入,不再进内核入口。
// 模型经 env 注入(AGENT_MODEL_BASE_URL / AGENT_MODEL_NAME / AGENT_MODEL_API_KEY),缺省 faux(mock 回复可启动)。
// 命令:/agents 角色清单 · /tools 已装工具 · /exit 退出;其余输入提交 durable 会话。

import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createNativeKernelApp } from '../durable/kernel-native.ts'
import { nativeAssistant } from '../host/native-agents.ts'
import { discoverEnvProviders } from '../kernel/core/provider-discovery.ts'

const nativeAgents = [nativeAssistant]

/** 本地 ollama 探测(1s 超时):可达则返回 OpenAI 兼容端点 + 首个模型 id */
async function detectOllama(): Promise<{ baseUrl: string; model: string } | null> {
  try {
    const resp = await fetch('http://127.0.0.1:11434/v1/models', { signal: AbortSignal.timeout(1000) })
    if (!resp.ok) return null
    const body = (await resp.json()) as { data?: Array<{ id?: string }> }
    const id = body.data?.[0]?.id
    if (!id) return null
    return { baseUrl: 'http://127.0.0.1:11434/v1', model: id }
  } catch {
    return null
  }
}

async function main(): Promise<void> {
  const stateDir = process.env.PI_KERNEL_STATE_DIR ?? '.pi-kernel-native-state'
  let baseUrl = process.env.AGENT_MODEL_BASE_URL
  let model = process.env.AGENT_MODEL_NAME
  const apiKey = process.env.AGENT_MODEL_API_KEY

  // 本地模型开箱:未配 env 时探测 ollama(11434),可达即用
  if (!baseUrl || !model) {
    const ollama = await detectOllama()
    if (ollama) {
      baseUrl = ollama.baseUrl
      model = ollama.model
      console.log(`[ollama] 检测到本地模型:${ollama.model}(自动接入)`)
    }
  }

  const kernel = await createNativeKernelApp({
    stateDir,
    agents: nativeAgents,
    ...((baseUrl && model) ? { model: { baseUrl, model, ...(apiKey ? { apiKey } : {}) } } : {}),
  })

  console.log(`纯 pi-durable agent 已就绪(${nativeAgents.length} 个原生角色 · 零业务 · durable 会话 + native 工具)`)
  console.log(`模型:${kernel.app.model.provider}/${kernel.app.model.modelId}${baseUrl && model ? '(BYO)' : '(faux,设 AGENT_MODEL_* 或装 ollama 接真模型)'}`)
  console.log('命令:/agents 角色清单 · /model [id] 查看/热切换模型 · /tools 已装工具 · /exit 退出')

  let current = nativeAgents[0]!
  // 人设切换 = 官方 per-conversation Agent(configure 一提交,instructions 进 pi.agent Doc)
  await kernel.app.root.configure({ instructions: current.systemPrompt }, BACKGROUND_CONTEXT)
  console.log(`当前角色:${current.id}(${current.role})`)

  let seenEntries = 0
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  rl.setPrompt('ar-native> ')
  rl.prompt()
  rl.on('line', (line) => {
    void (async () => {
      const t = line.trim()
      if (!t) return
      if (t === '/exit') {
        await kernel.close()
        process.exit(0)
      }
      if (t === '/agents') {
        console.log(nativeAgents.map((a) => `- ${a.id}  (${a.role})`).join('\n'))
        console.log('(原生入口零业务;业务角色由业务层经 createNativeKernelApp({ agents }) 注入)')
        return
      }
      if (t.startsWith('/use ')) {
        const id = t.slice(5).trim()
        const target = nativeAgents.find((a) => a.id === id)
        if (!target) {
          console.log(`未知角色:${id}`)
          return
        }
        await kernel.app.root.configure({ instructions: target.systemPrompt }, BACKGROUND_CONTEXT)
        current = target
        console.log(`已切换:${current.id}(${current.role})`)
        return
      }
      if (t === '/model') {
        console.log(`当前模型:${kernel.app.model.provider}/${kernel.app.model.modelId}`)
        return
      }
      if (t === '/providers') {
        const scan = discoverEnvProviders()
        console.log(scan.discovered.length > 0
          ? ['已发现供应商(env-key 自动):', ...scan.discovered.map((d) => `- ${d.provider}(${d.label})${d.defaultModel ? ` 缺省 ${d.defaultModel}` : ''}`)].join('\n')
          : '未发现已配置供应商(设 OPENAI_API_KEY/DEEPSEEK_API_KEY 等后重试)')
        return
      }
      if (t.startsWith('/model ')) {
        const id = t.slice(7).trim()
        if (!id) {
          console.log('用法:/model <modelId>')
          return
        }
        try {
          await kernel.app.root.configure({ model: { provider: kernel.app.model.provider, modelId: id } }, BACKGROUND_CONTEXT)
          console.log(`已切换模型:${id}(下一回合生效)`)
        } catch (error) {
          console.log(`切换失败:${error instanceof Error ? error.message : String(error)}`)
        }
        return
      }
      if (t === '/tools') {
        console.log('- mailer_send · mesh_list · experience_recall · package_list · processing_list')
        console.log('- mcp_list / mcp_discover / mcp_call · batch_snapshot · telemetry_list')
        console.log('- host_reload / host_list · agent_list / agent_run / agent_react_run · agent_pause / agent_resume')
        console.log('- credentials_list / credentials_resolve · documents_* / artifacts_* · data_*(自研数据端点,配 key 才真调)')
        return
      }
      try {
        const sub = await kernel.app.root.submit({ type: 'input', content: t, requestId: randomUUID() }, BACKGROUND_CONTEXT)
        await sub.wait(BACKGROUND_CONTEXT)
        const page = await kernel.app.root.entries({ order: 'ascending' }, 200, undefined, BACKGROUND_CONTEXT)
        const fresh = page.items.slice(seenEntries)
        seenEntries = page.items.length
        for (const e of fresh) {
          if (e.kind === 'pi.user') continue
          const text = (e.model ?? [])
            .map((m) => {
              const content = (m as { content?: unknown }).content
              if (typeof content === 'string') return content
              if (Array.isArray(content)) {
                return content
                  .map((p) => (p && typeof p === 'object' && (p as { type?: string }).type === 'text' ? String((p as { text?: string }).text ?? '') : ''))
                  .filter(Boolean)
                  .join('\n')
              }
              return ''
            })
            .filter((s: string) => s.length > 0)
            .join('\n')
          if (text) console.log(text)
        }
      } catch (error) {
        console.error(`[error] ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
      }
    })().finally(() => rl.prompt())
  })
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
