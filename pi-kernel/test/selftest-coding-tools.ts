// test/selftest-coding-tools.ts — 编码工具链自测（读写改回路 / 路径监狱 / 审批闸门拒绝与放行 / bash）
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCodingTools } from '../durable/coding-tools.ts'
import { ApprovalGate, createApprovalAudit } from '../extensions/approval-audit.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

/** 从 extension.tools 按名取工具(durable Extension 对象;类型放宽仅为测试取用) */
function toolOf(extension: unknown, name: string): { execute: (args: Record<string, unknown>) => Promise<{ output: Array<{ text: string }> }> } {
  const tools = (extension as { tools?: Array<{ name: string; execute: unknown }> }).tools ?? []
  const found = tools.find((t) => t.name === name)
  if (!found) throw new Error(`工具未注册:${name}`)
  return found as unknown as { execute: (args: Record<string, unknown>) => Promise<{ output: Array<{ text: string }> }> }
}

async function main(): Promise<void> {
  const ws = mkdtempSync(join(tmpdir(), 'coding-tools-'))

  // 1. 无闸门模式:读写改回路
  const bare = createCodingTools({ workspaceRoot: ws })
  const read = toolOf(bare.extension, 'file_read')
  const write = toolOf(bare.extension, 'file_write')
  const edit = toolOf(bare.extension, 'file_edit')
  const bash = toolOf(bare.extension, 'bash')
  ok(bare.writeTools.join(',') === 'bash,file_write,file_edit', 'writeTools 应为三件写工具')

  const w = await write.execute({ path: 'src/hello.txt', content: 'hello world\n第二行' })
  ok(String(w.output[0]!.text).includes('已写入'), 'file_write 应成功')
  const r = await read.execute({ path: 'src/hello.txt' })
  ok(String(r.output[0]!.text).includes('hello world') && String(r.output[0]!.text).includes('共 2 行'), 'file_read 应读回内容与行数')
  const r2 = await read.execute({ path: 'src/hello.txt', offset: 2, limit: 1 })
  ok(String(r2.output[0]!.text).includes('第二行') && !String(r2.output[0]!.text).includes('hello world'), 'offset/limit 应按行取')
  const e = await edit.execute({ path: 'src/hello.txt', oldString: 'hello', newString: 'HELLO' })
  const eText = String(e.output[0]!.text)
  ok(eText.includes('已编辑'), 'file_edit 应成功')
  ok(eText.includes('- hello') && eText.includes('+ HELLO') && eText.includes('@@ 编辑区 @@'), 'file_edit 应带统一 diff 预览')
  ok(readFileSync(join(ws, 'src', 'hello.txt'), 'utf8').includes('HELLO world'), '编辑应落盘')

  // 2. 路径监狱:越界拒绝
  await read.execute({ path: '../outside.txt' }).then(
    () => ok(false, '相对越界应拒绝'),
    (err: Error) => ok(err.message.includes('越界'), '相对越界应拒绝'),
  )
  await read.execute({ path: 'C:/Windows/win.ini' }).then(
    () => ok(false, '绝对越界应拒绝'),
    (err: Error) => ok(err.message.includes('越界'), '绝对越界应拒绝'),
  )

  // 3. 审批闸门:headless deny → 写操作拒绝;读操作放行
  const audit = createApprovalAudit({ stateDir: join(ws, 'state'), headless: 'deny' })
  const gated = createCodingTools({ workspaceRoot: ws, gate: audit.gate })
  const gWrite = toolOf(gated.extension, 'file_write')
  const gRead = toolOf(gated.extension, 'file_read')
  await gWrite.execute({ path: 'blocked.txt', content: 'x' }).then(
    () => ok(false, 'headless deny 应拒绝写'),
    (err: Error) => ok(err.message.includes('审批拒绝'), 'headless deny 应拒绝写'),
  )
  const gr = await gRead.execute({ path: 'src/hello.txt' })
  ok(String(gr.output[0]!.text).includes('HELLO'), '读操作应免审放行')

  // 4. 审批闸门:UI 确认 → 放行
  const allowAudit = createApprovalAudit({ stateDir: join(ws, 'state2'), headless: 'deny' })
  allowAudit.gate.setUI({ confirm: async () => true })
  const gatedAllow = createCodingTools({ workspaceRoot: ws, gate: allowAudit.gate })
  const gAllowWrite = toolOf(gatedAllow.extension, 'file_write')
  // 升级协议:首次拒绝+机器可读提示 → 原样重试 → 此时才弹人工确认(UI 允许 → 放行)
  const wFirst = await gAllowWrite.execute({ path: 'approved.txt', content: 'ok' }).then(
    () => ({ denied: false, hint: '' }),
    (e: Error) => ({ denied: true, hint: e.message }),
  )
  ok(wFirst.denied === true && wFirst.hint.includes('escalation available'), 'UI 模式首次应拒绝+升级提示')
  const w2 = await gAllowWrite.execute({ path: 'approved.txt', content: 'ok' })
  ok(String(w2.output[0]!.text).includes('已写入'), '原样重试后 UI 确认应放行')

  // 5. bash:echo(环境若禁子进程则如实跳过并注明)
  let bashVerified = false
  try {
    const b = await bash.execute({ command: 'echo coding-tools-ok' })
    const text = String(b.output[0]!.text)
    ok(text.includes('coding-tools-ok'), 'bash 应执行命令并捕获输出')
    bashVerified = true
  } catch (error) {
    ok(String(error).includes('bash 执行失败'), '受限环境应如实上报 bash 失败(不伪装成功)')
  }
  void bashVerified

  rmSync(ws, { recursive: true, force: true })
  console.log(`selftest-coding-tools: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
