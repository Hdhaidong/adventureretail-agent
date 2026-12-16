// test/selftest-channel-inbound.ts — 入站编排自测(零业务):验签归一消息 → 网关收件箱 → opt-in 任务 + 幂等
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMessageGateway } from '../durable/message-gateway.ts'
import { createTaskQueue } from '../durable/task-queue.ts'
import { createChannelInboundRouter } from '../durable/channel-inbound.ts'
import type { ChannelInboundMessage } from '../durable/channel-providers.ts'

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

const MSG: ChannelInboundMessage = {
  id: 'wamid.selftest.1',
  channel: 'whatsapp',
  peer: '8613800000000',
  from: '8613800000000',
  text: '帮我确认一下最近的发货安排',
  at: new Date().toISOString(),
}

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'channel-inbound-'))
  try {
    const gateway = createMessageGateway({ stateDir: join(dir, 'gw') })
    const queue = createTaskQueue({ stateDir: join(dir, 'tq') })

    // ① autoTask=true:收件箱入账 + 任务编排(instructions 带 [channel:id] 来源标记)
    const router = createChannelInboundRouter({ gateway, taskQueue: queue, autoTask: true })
    const r1 = await router.handle(MSG)
    ok(r1.duplicate === false && r1.inbox !== undefined, '首条应入收件箱')
    ok(r1.task !== undefined && r1.task.instructions.startsWith('[channel:whatsapp]'), '任务应带渠道来源标记')
    ok(queue.list().length === 1 && queue.list()[0]!.title === MSG.text.slice(0, 40), '任务标题应为正文截断')

    // ② 幂等:同 id 重放 → duplicate,不重复入账/建任务
    const r2 = await router.handle(MSG)
    ok(r2.duplicate === true && r2.inbox === undefined && r2.task === undefined, '重放应标记 duplicate 且无副作用')
    ok(queue.list().length === 1, '重放不应重复建任务')
    ok(router.seenCount() === 1, 'seenCount 应为 1')

    // ③ autoTask=false:只进收件箱,不建任务
    const router2 = createChannelInboundRouter({ gateway, autoTask: false })
    const r3 = await router2.handle({ id: 'wamid.2', channel: 'slack', peer: 'C01ABC', text: 'Slack 来信', at: new Date().toISOString() })
    ok(r3.inbox !== undefined && r3.task === undefined && r3.duplicate === false, 'autoTask 关应只入收件箱')

    // ④ 收件箱持久账:同 stateDir 重开网关,入站消息仍在(跨重启回读)
    const gateway2 = createMessageGateway({ stateDir: join(dir, 'gw') })
    const box = gateway2.unread('whatsapp')
    ok(box >= 1, `重开网关后 whatsapp 收件箱应有未读(实际 ${box})`)

    console.log(`selftest-channel-inbound: ${passed} 项断言全部通过`)
  } finally {
    await cleanup(dir)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
