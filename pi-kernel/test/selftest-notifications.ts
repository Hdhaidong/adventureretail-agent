// test/selftest-notifications.ts — 站内信（持久化）/ 系统通知（瞬时）分离自测
// 运行：npx jiti test/selftest-notifications.ts
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createNotificationCenter } from '../durable/notification-center.ts'

const root = mkdtempSync(join(tmpdir(), 'pi-kernel-notifications-'))
let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

function httpJson(port: number, method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers: payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {},
      },
      (res: any) => {
        let data = ''
        res.on('data', (chunk: Buffer) => (data += chunk))
        res.on('end', () => {
          let json: any = null
          try { json = JSON.parse(data) } catch { json = data }
          resolve({ status: res.statusCode ?? 0, json })
        })
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

async function main(): Promise<void> {
  // ---- 模块层 ----
  const stateDir = join(root, 'unit')
  const systemEvents: Array<{ type: string; title: string }> = []
  const eventKinds: string[] = []
  const center = createNotificationCenter({
    stateDir,
    onSystem: (event) => systemEvents.push({ type: event.type, title: event.title }),
    onEvent: (event) => eventKinds.push(event.kind),
  })

  const first = center.push({ type: 'task', title: '频道跟进已创建', body: 'WhatsApp 询盘', level: 'info' })
  const second = center.push({ type: 'approval', title: '报价草稿待审', level: 'warn', payload: { draftId: 'd-1' } })
  ok(center.list().length === 2, '应有 2 条站内信')
  ok(center.unreadCount() === 2, '未读应为 2')
  ok(center.list({ unreadOnly: true }).length === 2, 'unreadOnly 过滤')

  center.markRead(first.id)
  ok(center.unreadCount() === 1, '已读一条后未读应为 1')
  ok(center.markRead(first.id)?.readAt !== undefined, '重复已读幂等')

  center.markAllRead()
  ok(center.unreadCount() === 0, '全部已读后未读应为 0')
  ok(center.snapshot().counts.warn === 1, 'snapshot 级别统计')

  // 系统通知：瞬时，不落盘、不增加站内信
  center.system({ type: 'agent', title: '任务失败', level: 'error' })
  ok(systemEvents.length === 1 && systemEvents[0]!.title === '任务失败', '系统通知走 onSystem')
  ok(center.list().length === 2, '系统通知不应进入站内信')

  assert.throws(() => center.push({ type: 'x', title: '  ' }), /标题不能为空/)
  ok(eventKinds.filter((kind) => kind === 'created').length === 2, '创建事件应各发一次')

  // 回读
  const reloaded = createNotificationCenter({ stateDir })
  ok(reloaded.list().length === 2, '重启回读站内信')
  ok(reloaded.unreadCount() === 0, '已读状态应保留')
  ok(reloaded.list()[0]!.type === 'approval' || reloaded.list()[0]!.type === 'task', '类型回读')

  // ---- API 层 + 装配 ----
  const { createCliApp } = await import('../cli/cli-app.ts')
  const app = await createCliApp({ stateDir: join(root, 'app'), consolePort: 0 })
  ok(app.notifications !== undefined, '站内信应默认装配')
  const tools = app.registry.snapshot().tools().map((entry) => (entry.tool as { name?: string }).name ?? '')
  ok(tools.includes('notification_list'), '应注册只读 notification_list 工具')
  const port = app.console.port
  const created = await httpJson(port, 'POST', '/api/notifications', { type: 'task', title: 'API 通知', level: 'warn' })
  ok(created.status === 201 && created.json?.notification?.title === 'API 通知', 'POST /api/notifications 应 201')
  const id = created.json.notification.id as string
  const listed = await httpJson(port, 'GET', '/api/notifications?unreadOnly=1')
  ok(listed.status === 200 && listed.json.enabled === true, 'GET 应启用')
  ok(listed.json.counts.unread === 1, 'API 未读应为 1')
  const read = await httpJson(port, 'POST', `/api/notifications/${encodeURIComponent(id)}/read`)
  ok(read.status === 200 && read.json?.notification?.readAt, '标记已读应成功')
  const all = await httpJson(port, 'POST', '/api/notifications/read-all')
  ok(all.status === 200 && typeof all.json.changed === 'number', 'read-all 应返回变更数')
  const bad = await httpJson(port, 'POST', '/api/notifications', { title: '' })
  ok(bad.status === 400, '空标题应 400')
  await app.close()

  rmSync(root, { recursive: true, force: true })
  console.log(`selftest-notifications: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
