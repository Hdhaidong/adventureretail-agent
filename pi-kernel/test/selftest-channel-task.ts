// test/selftest-channel-task.ts — 频道(WhatsApp/企业微信/Slack) → 任务管理 打通自测
// 运行：npx jiti test/selftest-channel-task.ts
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { get, request } from 'node:http'

const stateDir = mkdtempSync(join(tmpdir(), 'pi-kernel-channel-task-'))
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
        headers: payload
          ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }
          : {},
      },
      (res) => {
        let data = ''
        res.on('data', (chunk) => (data += chunk))
        res.on('end', () => {
          let json: any = null
          try {
            json = JSON.parse(data)
          } catch {
            json = data
          }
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
  const { createCliApp } = await import('../cli/cli-app.ts')
  const app = await createCliApp({ stateDir, consolePort: 0 })
  const port = app.console.port

  // 频道:默认 WhatsApp / 企业微信 / Slack
  const channels = await httpJson(port, 'GET', '/api/channels')
  ok(channels.status === 200 && channels.json.enabled === true, '频道应启用')
  const ids = (channels.json.channels as Array<{ id: string; brandName: string }>).map((c) => c.id)
  ok(ids.includes('whatsapp') && ids.includes('wecom') && ids.includes('slack'), '应含 whatsapp/wecom/slack 三个频道')
  const names = (channels.json.channels as Array<{ brandName: string }>).map((c) => c.brandName)
  ok(names.includes('WhatsApp') && names.includes('企业微信') && names.includes('Slack'), '展示名应正确')

  // 网关收发（宿主/UI 入口）+ 统计投影
  const inbound = await httpJson(port, 'POST', '/api/channels/whatsapp/message', { text: '请报 500 台 FOB 价' })
  ok(inbound.status === 201, '网关入站应 201')
  const outbound = await httpJson(port, 'POST', '/api/channels/whatsapp/message', { text: '已收到，2 个工作日内报价', direction: 'out' })
  ok(outbound.status === 201, '网关出站应 201')
  const gateway = await httpJson(port, 'GET', '/api/channels')
  const wa = (gateway.json.channels as Array<{ id: string; inbound: number; outbound: number; unread: number }>).find((c) => c.id === 'whatsapp')
  ok(wa?.inbound === 1 && wa?.outbound === 1, '频道应统计入/出各 1')
  ok(wa?.unread === 1, '入站未读应为 1')
  ok(gateway.json.totals?.inbound === 1 && gateway.json.totals?.outbound === 1, '网关 totals 应汇总入/出')

  // 入站附件（星轨式：原始字节落盘，jsonl 只存元数据）
  const withFile = await httpJson(port, 'POST', '/api/channels/whatsapp/message', {
    text: '报价单见附件',
    attachments: [{ name: 'quote.pdf', base64: Buffer.from('PDFDEMO').toString('base64'), mime: 'application/pdf' }],
  })
  ok(withFile.status === 201, '带附件的入站应 201')
  const attachment = withFile.json?.message?.attachments?.[0]
  ok(attachment?.name === 'quote.pdf' && attachment?.size === 7, '附件元数据应正确')
  ok(typeof attachment?.path === 'string' && existsSync(attachment.path), '附件应落盘到本地路径')
  const rejectedOut = await httpJson(port, 'POST', '/api/channels/whatsapp/message', {
    text: '出站带附件',
    direction: 'out',
    attachments: [{ name: 'x.txt', base64: Buffer.from('x').toString('base64') }],
  })
  ok(rejectedOut.status === 400, '出站附件应拒绝（走草稿闸门）')
  // 从频道建任务(宿主/UI 写入口)
  const created = await httpJson(port, 'POST', '/api/tasks', {
    title: '频道跟进：WhatsApp',
    instructions: '[channel:whatsapp] 处理来自 WhatsApp 的消息',
  })
  ok(created.status === 201, `建任务应 201，实际 ${created.status}`)
  const taskId = created.json?.task?.id as string
  ok(typeof taskId === 'string' && taskId.length > 0, '应返回任务 id')

  // 任务列表里能看到队列任务,且 instructions 带频道标记
  const tasks = await httpJson(port, 'GET', '/api/tasks')
  const queue = (tasks.json.queue ?? []) as Array<{ id: string; title: string; state: string }>
  ok(queue.some((t) => t.id === taskId && t.title.includes('WhatsApp')), '任务队列应包含新任务')
  const detail = app.taskQueue?.list().find((t) => t.id === taskId)
  ok(detail?.instructions.includes('[channel:whatsapp]'), '任务应带频道来源标记')
  ok(detail?.createdBy === 'host', '任务来源应为 host')

  // 参数校验
  const bad = await httpJson(port, 'POST', '/api/tasks', { title: '' })
  ok(bad.status === 400, '缺 title/instructions 应 400')

  await app.close()
  rmSync(stateDir, { recursive: true, force: true })
  console.log(`selftest-channel-task: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
