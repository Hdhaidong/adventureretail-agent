// cli/cli-main.ts — Adventureretail 品牌 agent · code 版入口(npm run cli)。
// 交互式 REPL:自然语言对话 + slash 命令(命令面实现在 cli/slash.ts,headless 测试可导入复用)。
// 写工具触发审批闸门时,终端内 y/N 交互确认(PK-1 红线:AI 仅草稿,人工点头才执行)。
// 内核 = pi-kernel durable(先落盘再执行/重开续跑);面板投影默认 8901(与 WebUI 版 8900 平行)。
// 装配 = cli-app.ts(选项 A:code 壳自带装配,brand-app.ts 已废弃删除)。

import readline from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { loadBrandEnvFile, ADVENTURE_RETAIL_BRAND, createCliApp } from './cli-app.ts'
import { printSlash } from './slash.ts'
import type { ApprovalUI } from '../extensions/approval-audit.ts'

const ctx = BACKGROUND_CONTEXT

function entryTexts(entry: { kind: string; model?: unknown }): string[] {
  if (entry.kind !== 'pi.assistant' || !Array.isArray(entry.model)) return []
  const texts: string[] = []
  for (const message of entry.model as ReadonlyArray<{ role?: string; content?: unknown }>) {
    if (message.role !== 'assistant') continue
    const content = message.content
    if (typeof content === 'string') texts.push(content)
    else if (Array.isArray(content)) {
      for (const block of content) {
        if (block && typeof block === 'object' && 'type' in block && block.type === 'text' && 'text' in block) {
          texts.push(String(block.text))
        }
      }
    }
  }
  return texts
}

function replApprovalUI(rl: readline.ReadLine): ApprovalUI {
  return {
    async confirm(title, message) {
      const answer = (await rl.question(`\n[审批] ${title}\n       ${message}\n       允许执行? (y/N) `)).trim().toLowerCase()
      return answer === 'y' || answer === 'yes'
    },
  }
}

async function main(): Promise<void> {
  loadBrandEnvFile()
  // serve 常驻模式(--serve):不起 REPL,面板+API 常驻(产品服务器形态;一键启动器用)
  if (process.argv.includes('--serve')) {
    const app = await createCliApp({ consolePort: envInt('AR_CLI_CONSOLE_PORT') ?? 8901 })
    console.log(`${ADVENTURE_RETAIL_BRAND.name} · serve 模式(面板常驻)`)
    console.log(`面板: http://127.0.0.1:${app.consolePort}`)
    console.log(`API: http://127.0.0.1:${app.consolePort}/api/overview`)
    console.log('Ctrl+C 退出。')
    setInterval(() => undefined, 1 << 30) // 事件循环保活
    return
  }
  const rl = readline.createInterface({ input: stdin, output: stdout })
  let closing = false
  // code 模式默认 = 非业务化底座（不带 CRM / 中国制造网等业务插件）。
  // 需要业务能力时显式开启：AR_CRM=1（CRM）、AR_MIC=1（中国制造网）。
  // CLI 专属端口链:不读 AR_CONSOLE_PORT(那是 WebUI 版端口,8900),默认 8901 与之平行。
  const app = await createCliApp({
    approvalUI: replApprovalUI(rl),
    consolePort: envInt('AR_CLI_CONSOLE_PORT') ?? 8901,
    ...(process.env.AR_CRM === '1' ? { crm: {} } : {}),
    ...(process.env.AR_MIC === '1' ? { mic: {} } : {}),
    ...(process.env.AR_KNOWLEDGE === '1'
      ? { knowledge: { dirs: [join(dirname(fileURLToPath(import.meta.url)), '..', 'knowledge')] } }
      : {}),
  })
  const readEntries = async (): Promise<ReadonlyArray<{ kind: string; model?: unknown }>> => {
    const conv = await app.harness.conversation(app.root.id, ctx)
    const page = await conv.entries({ order: 'ascending' }, 1_000_000, undefined, ctx)
    return page.items
  }
  let seen = (await readEntries()).length
  const shutdown = async (reason: string): Promise<void> => {
    if (closing) return
    closing = true
    console.log(`\n(${reason},关闭中…)`)
    rl.close()
    try {
      await app.close()
    } finally {
      process.exit(0)
    }
  }
  rl.on('SIGINT', () => void shutdown('Ctrl+C'))
  console.log(`${ADVENTURE_RETAIL_BRAND.name} · code 版 REPL(${ADVENTURE_RETAIL_BRAND.tagline})`)
  console.log(`内核: pi-kernel durable · 状态: ${app.stateDir}`)
  console.log(`面板: http://127.0.0.1:${app.consolePort}`)
  console.log('输入 /help 查看命令;其他输入 = 对话消息;Ctrl+C 或 /exit 退出。\n')
  for (;;) {
    let line: string
    try {
      line = await rl.question('AR> ')
    } catch {
      break // stdin 关闭
    }
    const trimmed = line.trim()
    if (trimmed.length === 0) continue
    if (trimmed === '/exit' || trimmed.toLowerCase() === 'exit' || trimmed.toLowerCase() === 'quit') {
      await shutdown('exit')
      return
    }
    if (trimmed.startsWith('/')) {
      await printSlash(app, trimmed)
      continue
    }
    try {
      const sub = await app.root.submit({ type: 'input', content: trimmed }, ctx)
      const settled = await sub.wait(ctx)
      if (settled.status !== 'done') {
        console.log(`(会话结束:${settled.status})`)
      }
    } catch (error) {
      console.log(`(出错:${String(error)})`)
      continue
    }
    const entries = await readEntries()
    for (let i = seen; i < entries.length; i++) {
      for (const text of entryTexts(entries[i])) console.log(text)
    }
    seen = entries.length
  }
}

function envInt(name: string): number | undefined {
  const raw = process.env[name]
  if (!raw || raw.length === 0) return undefined
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) ? n : undefined
}

main().catch((error) => {
  console.error('启动失败:', error)
  process.exit(1)
})
