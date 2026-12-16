// cli/print-main.ts — print/JSON 单发模式(上游对齐矩阵 #2 残项,对齐 pi -p "query")。
// 零业务红线:原生入口不装配任何业务角色/提示词——默认中性助手(host/native-agents.ts),
// 业务角色由业务层(host 侧)注入后再用。
// 用法:npm run agent:print -- "你的问题"          → 纯文本回复(stdout)
//      npm run agent:print -- --json "你的问题"   → JSON 帧 {text, sessionId, entries, agent, model, at}
// 模型口径:AGENT_MODEL_BASE_URL/NAME/API_KEY,缺省 faux(可启动;测试经 onKernel 编排 setResponses)。
// runPrintOnce 导出供自测直调(不经 spawn,沙箱友好);人类日志一律 stderr。

import { randomUUID } from 'node:crypto'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createNativeKernelApp, type NativeKernel } from '../durable/kernel-native.ts'
import { nativeAssistant } from '../host/native-agents.ts'

export interface PrintOnceOptions {
  stateDir: string
  input: string
  model?: { baseUrl: string; model: string; apiKey?: string }
  /** 内核装配后、提交前的钩子(测试用它编排 faux.setResponses;宿主可做业务注入) */
  onKernel?: (kernel: NativeKernel) => Promise<void> | void
}

export interface PrintResult {
  text: string
  sessionId: string
  entries: number
  agent: string
  model: string
  at: string
}

/** 从 durable 会话 entries 提取最近一条 assistant 文本(与 agent-native-main 同口径) */
export function extractAssistantText(items: readonly unknown[]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const e = items[i] as { kind?: string; model?: Array<{ content?: unknown }> }
    if (e.kind === 'pi.user') continue
    const text = (e.model ?? [])
      .map((m) => {
        const content = m.content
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
    if (text) return text
  }
  return ''
}

/** 单发一问一答:装配(零业务) → configure 中性角色 → submit → wait → 提取回复 → close */
export async function runPrintOnce(opts: PrintOnceOptions): Promise<PrintResult> {
  if (!opts.input.trim()) throw new Error('print 模式:问题不能为空')
  const kernel = await createNativeKernelApp({
    stateDir: opts.stateDir,
    agents: [nativeAssistant],
    ...(opts.model ? { model: opts.model } : {}),
  })
  try {
    await opts.onKernel?.(kernel)
    await kernel.app.root.configure({ instructions: nativeAssistant.systemPrompt }, BACKGROUND_CONTEXT)
    const sub = await kernel.app.root.submit({ type: 'input', content: opts.input, requestId: randomUUID() }, BACKGROUND_CONTEXT)
    const done = await sub.wait(BACKGROUND_CONTEXT)
    const page = await kernel.app.root.entries({ order: 'ascending' }, 200, undefined, BACKGROUND_CONTEXT)
    const text = extractAssistantText(page.items)
    if (!text && done.status !== 'done') {
      throw new Error(`print 模式:回合未完成(status=${done.status})且无可提取回复——检查模型通道(缺省 faux 需 onKernel 编排或 AGENT_MODEL_* env)`)
    }
    return {
      text,
      sessionId: String(kernel.app.root.id),
      entries: page.items.length,
      agent: nativeAssistant.id,
      model: opts.model?.model ?? 'faux',
      at: new Date().toISOString(),
    }
  } finally {
    await kernel.close()
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const json = argv.includes('--json')
  const input = argv.filter((a) => !a.startsWith('--')).join(' ').trim()
  if (!input) {
    process.stderr.write('用法:npm run agent:print -- [--json] "你的问题"\n')
    process.exit(1)
  }
  const stateDir = process.env.PI_KERNEL_STATE_DIR ?? '.pi-kernel-print-state'
  const baseUrl = process.env.AGENT_MODEL_BASE_URL
  const model = process.env.AGENT_MODEL_NAME
  const apiKey = process.env.AGENT_MODEL_API_KEY
  const result = await runPrintOnce({
    stateDir,
    input,
    ...(baseUrl && model ? { model: { baseUrl, model, ...(apiKey ? { apiKey } : {}) } } : {}),
  })
  process.stdout.write(json ? `${JSON.stringify(result)}\n` : `${result.text}\n`)
}

// 入口守卫:jiti 直跑时脚本路径在 argv[2],node 直跑语境在 argv[1] —— 两者都认
const invokedAsPrintMain = process.argv
  .slice(1)
  .some((a) => a.replaceAll('\\', '/').endsWith('cli/print-main.ts'))
if (invokedAsPrintMain) {
  main().catch((error) => {
    process.stderr.write(`[fatal] ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
    process.exit(1)
  })
}
