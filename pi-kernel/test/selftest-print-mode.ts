// test/selftest-print-mode.ts — print/JSON 单发模式自测(runPrintOnce 进程内直调;faux 经 onKernel 编排;零业务回归)
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux'
import { runPrintOnce } from '../cli/print-main.ts'
import { nativeAssistant } from '../host/native-agents.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function cleanup(path: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    try {
      rmSync(path, { recursive: true, force: true })
      return
    } catch (error) {
      if (i === 4) {
        console.warn(`[warn] 清理未完成(文件锁):${(error as Error).message.split('\n')[0]}`)
        return
      }
      await new Promise((r) => setTimeout(r, 200))
    }
  }
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'print-mode-'))
  try {
    // ① 单发一问一答(faux 编排):回复原样返回 + entries ≥3(用户/系统/助手)
    const r1 = await runPrintOnce({
      stateDir: join(dir, 'state'),
      input: '自测:请原样回复 PONG',
      onKernel: (kernel) => {
        kernel.faux?.setResponses([fauxAssistantMessage('PONG')])
      },
    })
    ok(r1.text === 'PONG', `faux 编排回复应原样返回(实际:${r1.text.slice(0, 60)})`)
    ok(r1.entries >= 3, `会话 entries 应 ≥3(实际 ${r1.entries})`)
    ok(r1.agent === 'assistant' && r1.sessionId.length > 0, '原生角色 assistant/会话 id 应返回')

    // ② 二连发(同 stateDir 重开):编排第二答
    const r2 = await runPrintOnce({
      stateDir: join(dir, 'state'),
      input: '再问一次',
      onKernel: (kernel) => {
        kernel.faux?.setResponses([fauxAssistantMessage('OK-2')])
      },
    })
    ok(r2.text === 'OK-2', '第二次单发应拿到新编排回复')

    // ③ 空输入诚实报错
    await assert.rejects(() => runPrintOnce({ stateDir: join(dir, 'state'), input: '   ' }), /不能为空/, '空输入应拒绝')

    // ④ 零业务回归:原生角色提示词不含业务词
    ok(!/市场调研|Listing|SKU|电商/.test(nativeAssistant.systemPrompt), '原生角色提示词应零业务')
  } finally {
    await cleanup(dir)
  }
  console.log(`selftest-print-mode: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
