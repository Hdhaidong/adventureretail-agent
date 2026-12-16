// test/selftest-cli-slash.ts — PI code 模式命令面自测（/business /connections /mic /help）
// 运行：npx jiti test/selftest-cli-slash.ts
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCliApp } from '../cli/cli-app.ts'
import { printSlash, HELP } from '../cli/slash.ts'

const stateDir = mkdtempSync(join(tmpdir(), 'pi-kernel-cli-slash-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

async function capture(app: Awaited<ReturnType<typeof createCliApp>>, command: string): Promise<string[]> {
  const logs: string[] = []
  const original = console.log
  console.log = (...args: unknown[]) => {
    logs.push(args.map((a) => String(a)).join(' '))
  }
  try {
    await printSlash(app, command)
  } finally {
    console.log = original
  }
  return logs
}

async function main(): Promise<void> {
  // 品牌剥离后内核零内置知识包(v2.2.0 修正):测试自带临时夹具,机制覆盖不变、零业务依赖
  const knowledgeDir = mkdtempSync(join(tmpdir(), 'pi-kernel-knowledge-fixture-'))
  const packDir = join(knowledgeDir, 'ar-fixture-pack')
  mkdirSync(packDir, { recursive: true })
  const slaContent = '询盘 48 小时内必须回复，超时进入询盘超时异常。'
  writeFileSync(join(packDir, 'inquiry-sla.md'), slaContent, 'utf8')
  writeFileSync(
    join(packDir, 'pack.json'),
    JSON.stringify({
      id: 'ar-fixture-pack',
      name: '自测夹具知识包',
      version: '1.0.0',
      updatedAt: '2026-12-16',
      entries: [{ id: 'inquiry-sla', title: '询盘 SLA', tags: ['询盘'], file: 'inquiry-sla.md', sha256: createHash('sha256').update(slaContent, 'utf8').digest('hex') }],
    }),
    'utf8',
  )
  const app = await createCliApp({ stateDir, consolePort: 0, knowledge: { dirs: [knowledgeDir] } })
  ok(app.business !== undefined, '业务清单底座应装配')
  ok(app.connections !== undefined, '连接底座应装配')
  ok(app.knowledge !== undefined, '知识包底座应装配')

  // /help 暴露新命令
  ok(HELP.includes('/business') && HELP.includes('/connections'), 'HELP 应列出新命令')

  // /business:自动登记的两条 MIC 业务线
  const businessLogs = await capture(app, '/business')
  const businessText = businessLogs.join('\n')
  ok(businessText.includes('业务线 0'), `业务清单默认应为空，实际：${businessText.split('\n')[0]}`)
  ok(!businessText.includes('中国制造网 · 供应商店铺'), '/business 不应自动出现供应商店铺')

  // /connections:空清单也要有可读输出
  const connLogs = await capture(app, '/connections')
  ok(connLogs.join('\n').includes('连接 0'), '/connections 应输出连接统计')

  // /knowledge:列表 + 检索
  const knowledgeLogs = await capture(app, '/knowledge')
  const knowledgeText = knowledgeLogs.join('\n')
  ok(knowledgeText.includes('ar-fixture-pack@1.0.0'), '/knowledge 应列出夹具知识包')
  ok(knowledgeText.includes('询盘'), '/knowledge 应列出询盘条目')
  const knowledgeSearch = await capture(app, '/knowledge 询盘')
  ok(knowledgeSearch.join('\n').includes('ar-fixture-pack/'), '/knowledge 检索应命中条目')

  // /task…:频道 → 任务管理（code 模式）
  const createdLogs = await capture(app, '/task new whatsapp 跟进 Ali 的报价')
  ok(createdLogs.join('\n').includes('已创建任务'), '/task new 应创建任务')
  const task = app.taskQueue!.list().find((t) => t.title.includes('跟进 Ali'))
  ok(task !== undefined, '任务队列应包含新任务')
  ok(task?.instructions.includes('[channel:whatsapp]'), '任务应带频道来源标记')
  ok(task?.createdBy === 'host', '任务来源应为 host')
  const taskListLogs = await capture(app, '/task list')
  ok(taskListLogs.join('\n').includes('来源 whatsapp'), '/task list 应显示频道来源')
  const badChannel = await capture(app, '/task new nope x')
  ok(badChannel.join('\n').includes('未知频道'), '未知频道应拒绝')

  // 未装配时的降级（纯底座形态）
  const bare = await createCliApp({ stateDir: join(stateDir, 'bare'), consolePort: 0 })
  const bareKnowledge = await capture(bare, '/knowledge')
  ok(bareKnowledge.join('\n').includes('未装配'), '/knowledge 未装配时应诚实降级')
  await bare.close()

  await app.close()
  rmSync(knowledgeDir, { recursive: true, force: true })
  rmSync(stateDir, { recursive: true, force: true })
  console.log(`selftest-cli-slash: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
