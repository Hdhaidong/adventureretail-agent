// test/selftest-coding-sandbox.ts — 对齐 Codex 隔离威胁模型:bash 执行强制经 SandboxProvider(注入捕获实例实证)。
// docker 真跑不在自测(环境无 docker 时诚实报错路径由 provider 自带);本测证明「bash 必经 provider」这一强制。
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCodingTools } from '../durable/coding-tools.ts'
import { ApprovalGate } from '../extensions/approval-audit.ts'
import type { SandboxProvider, SandboxRunOptions, SandboxRunResult } from '../durable/sandbox-provider.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

/** 捕获型沙箱供应商:记录每次 run,返回固定输出 */
class CapturingSandboxProvider implements SandboxProvider {
  readonly kind = 'local' as const
  readonly runs: SandboxRunOptions[] = []
  run(options: SandboxRunOptions): Promise<SandboxRunResult> {
    this.runs.push(options)
    return Promise.resolve({ exit: 0, stdout: 'captured-output', stderr: '' })
  }
}

async function main(): Promise<void> {
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'coding-sandbox-'))
  try {
    const provider = new CapturingSandboxProvider()
    const gate = new ApprovalGate(() => {}, 'allow')
    const coding = createCodingTools({ workspaceRoot, gate, sandbox: provider })

    // 取 bash 工具并执行
    const tools = (coding.extension as unknown as { tools: Array<{ name: string; execute: (args: Record<string, unknown>, ctx?: unknown) => Promise<{ output: Array<{ text: string }> }> }> }).tools
    const bash = tools.find((t) => t.name === 'bash')
    ok(bash !== undefined, 'bash 工具应在装配面')

    // 审批升级协议:首拒(升级提示)→ 原样重试 → 放行(与 channels_send 同一握手)
    // 审批升级协议助手:首拒(升级提示)→ 原样重试 → 放行(每次新参数都需重新握手,DSH 语义)
    const approvedExecute = async (args: Record<string, unknown>): Promise<{ output: Array<{ text: string }> }> => {
      try {
        return await bash!.execute(args)
      } catch {
        return await bash!.execute(args)
      }
    }

    // 首调拦截显式验证一次
    let denied = ''
    try {
      await bash!.execute({ command: 'echo hi' })
    } catch (error) {
      denied = (error as Error).message
    }
    ok(denied.includes('审批拒绝') || denied.includes('人工确认'), `首调应被审批拦截(实际:${denied.slice(0, 60)})`)

    const result = await approvedExecute({ command: 'echo hi' })
    ok(provider.runs.length === 1, `重试后 bash 应强制经 SandboxProvider(实际 runs=${provider.runs.length})`)
    ok(provider.runs[0]!.cwd === workspaceRoot, 'provider 收到的 cwd 应为工作区(路径监狱锚点)')
    ok(provider.runs[0]!.command === 'echo hi', 'provider 应收到原始命令')
    ok(result.output[0]!.text.includes('captured-output'), '输出应来自 provider 结果')
    ok(result.output[0]!.text.includes('[exit 0]'), '退出码应透出')

    // 二连执行(新参数,自行握手):全部走 provider(无旁路)
    await approvedExecute({ command: 'echo again' })
    ok(provider.runs.length === 2, '第二次执行仍应经 provider')

    console.log(`selftest-coding-sandbox: ${passed} 项断言全部通过`)
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
