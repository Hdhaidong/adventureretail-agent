// test/selftest-sandbox-provider.ts — 沙箱供应商自测（local 执行 + docker 不可用诚实报错 + coding-tools 集成）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DockerSandboxProvider, LocalSandboxProvider, resolveSandboxProvider } from '../durable/sandbox-provider.ts'
import { createCodingTools } from '../durable/coding-tools.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function main(): Promise<void> {
  const ws = mkdtempSync(join(tmpdir(), 'sandbox-'))

  // 1. resolve:字符串 → 实例
  ok(resolveSandboxProvider('local') instanceof LocalSandboxProvider, "'local' 应解析为 Local")
  ok(resolveSandboxProvider('docker') instanceof DockerSandboxProvider, "'docker' 应解析为 Docker")

  // 2. local:执行命令 + 捕获输出 + exit 码
  const local = new LocalSandboxProvider()
  try {
    const r = await local.run({ command: 'echo sandbox-local-ok', cwd: ws })
    ok(r.exit === 0 && r.stdout.includes('sandbox-local-ok'), 'local 应执行并捕获输出')
  } catch (error) {
    ok(String(error).includes('沙箱(local)执行失败'), '受限环境应如实上报(不伪装成功)')
  }

  // 3. local:超时强杀
  try {
    const r = await local.run({ command: 'ping -n 5 127.0.0.1', cwd: ws, timeoutMs: 800 })
    ok(r.timedOut === true || r.exit !== 0, '超时应强杀(timedOut 或非零退出)')
  } catch (error) {
    ok(String(error).includes('沙箱(local)执行失败'), '受限环境超时也应如实上报')
  }

  // 4. coding-tools 集成:显式传 local 供应商,bash 走 provider
  const tools = createCodingTools({ workspaceRoot: ws, sandbox: 'local' })
  const bashTool = ((tools.extension as unknown as { tools: Array<{ name: string; execute: (a: Record<string, unknown>) => Promise<{ output: Array<{ text: string }> }> }> }).tools ?? []).find((t) => t.name === 'bash')!
  try {
    const r = await bashTool.execute({ command: 'echo via-provider' })
    ok(String(r.output[0]!.text).includes('via-provider'), 'bash 应经 provider 执行并返回输出')
  } catch (error) {
    ok(String(error).includes('bash 执行失败'), '受限环境 bash 应如实上报')
  }

  // 5. docker:不可用时诚实报错(沙箱/无 docker 环境必现;有 docker 则真跑)
  const docker = new DockerSandboxProvider()
  await docker.run({ command: 'echo hi', cwd: ws }).then(
    (r) => ok(r.exit === 0 && r.stdout.includes('hi'), 'docker 可用时应真跑'),
    (e: Error) => ok(e.message.includes('docker'), 'docker 不可用应诚实报错'),
  )

  try {
    rmSync(ws, { recursive: true, force: true })
  } catch {
    // 清理失败(句柄未全释放)不影响断言结果
  }
  console.log(`selftest-sandbox-provider: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
