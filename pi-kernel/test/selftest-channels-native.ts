// test/selftest-channels-native.ts — 真实渠道自测（假 API 端点:WhatsApp/Telegram 发送 + 审批两次握手 + outbox 落盘 + 重启回读 + 诚实未配置）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDurableApp } from '../durable/app.ts'
import { createNativeChannels, WhatsAppProvider, TelegramProvider, type ChannelSendInput } from '../durable/channels-native.ts'
import { SlackProvider } from '../durable/channel-providers.ts'
import { ApprovalGate } from '../extensions/approval-audit.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

/** 假 API:WhatsApp/Telegram/Slack 端点回成功(签名放宽后 cast 成 typeof fetch) */
function fakeFetchImpl(url: unknown): unknown {
  const u = String(url)
  if (u.includes('graph.facebook.com')) {
    return Promise.resolve(Response.json({ messages: [{ id: 'wamid.test123' }] }))
  }
  if (u.includes('api.telegram.org')) {
    return Promise.resolve(Response.json({ ok: true, result: { message_id: 42 } }))
  }
  if (u.includes('slack.com/api/chat.postMessage')) {
    return Promise.resolve(Response.json({ ok: true, ts: '1712345678.000300' }))
  }
  return Promise.resolve(new Response('not found', { status: 404 }))
}

const fakeFetch = fakeFetchImpl as unknown as typeof fetch

function main(): void {
  void (async () => {
    const dir = mkdtempSync(join(tmpdir(), 'channels-native-'))
    const app = await createDurableApp({ stateDir: join(dir, 'state') })

    // 1. 未配置渠道:诚实降级(不伪装成功)
    const unconfigured = createNativeChannels(app.harness, {
      providers: [new WhatsAppProvider(), new TelegramProvider()],
    } as never)
    const st = unconfigured.status()
    ok(st.length === 2 && st.every((s) => !s.configured), '缺省应两渠道均未配置')
    const honest = await unconfigured.send({ channel: 'whatsapp', to: '8613800000000', text: '测试' })
    ok(honest.status === 'failed' && (honest.error ?? '').includes('未配置'), '未配置应诚实报 failed+提示')
    ok((await unconfigured.history()).length >= 1, '诚实失败也应落 outbox(可审计)')

    // 2. 已配置(假端点):WhatsApp/Telegram/Slack 真发送路径
    const ch = createNativeChannels(app.harness, {
      providers: [new WhatsAppProvider('tok', 'phone123'), new TelegramProvider('bot123'), new SlackProvider('xoxb-test')],
      fetchImpl: fakeFetch,
    })
    const w = await ch.send({ channel: 'whatsapp', to: '12025550123', text: '您好,我们是 Adventureretail 供应商' })
    ok(w.status === 'sent' && w.providerMessageId === 'wamid.test123', 'WhatsApp 应发送并取回消息 id')
    const t = await ch.send({ channel: 'telegram', to: '98765', text: '询价跟进' })
    ok(t.status === 'sent' && t.providerMessageId === '42', 'Telegram 应发送并取回消息 id')
    const s = await ch.send({ channel: 'slack', to: 'C01ABC', text: '询价跟进(Slack)' })
    ok(s.status === 'sent' && s.providerMessageId === '1712345678.000300', 'Slack 应发送并取回消息 ts')

    // 3. 审批升级协议:UI 模式两次握手
    const gate = new ApprovalGate(() => {}, 'deny')
    gate.require('channels_send', { reason: '对外发信需人工确认' })
    gate.setUI({ confirm: async () => true })
    const gated = createNativeChannels(app.harness, {
      providers: [new TelegramProvider('bot123')],
      gate,
      fetchImpl: fakeFetch,
    })
    const g1 = await gated.send({ channel: 'telegram', to: '111', text: '第一次' })
    ok(g1.status === 'failed' && (g1.error ?? '').includes('escalation available'), '首次应拒绝+升级提示')
    const g2 = await gated.send({ channel: 'telegram', to: '111', text: '第一次' })
    ok(g2.status === 'sent', '原样重试后 UI 确认应放行')

    // 4. 持久化:重开回读 outbox
    const app2 = await createDurableApp({ stateDir: join(dir, 'state') })
    const ch2 = createNativeChannels(app2.harness, { providers: [new WhatsAppProvider('tok', 'phone123')], fetchImpl: fakeFetch })
    const hist = await ch2.history(100)
    ok(hist.length >= 4, `重开应回读 outbox(实际 ${hist.length})`)
    ok(hist.some((o) => o.providerMessageId === 'wamid.test123'), 'WhatsApp 消息 id 应持久化')
    await app2.close()

    await app.close()
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      /* 清理失败不阻断 */
    }
    console.log(`selftest-channels-native: ${passed} 项断言全部通过`)
  })().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}

void main()
