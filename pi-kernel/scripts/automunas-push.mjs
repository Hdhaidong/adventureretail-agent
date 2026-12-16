// scripts/automunas-push.mjs — 本地联调：按契约签名推送一条 AutoManus 事件
// 用法：PI_URL=http://127.0.0.1:8902 AUTOMUNAS_WEBHOOK_SECRET=... node scripts/automunas-push.mjs support '{"id":"t-1","text":"..."}'
import { createHmac } from 'node:crypto'

const base = (process.env.PI_URL ?? 'http://127.0.0.1:8902').replace(/\/+$/, '')
const secret = process.env.AUTOMUNAS_WEBHOOK_SECRET
if (!secret) {
  console.error('缺少 AUTOMUNAS_WEBHOOK_SECRET')
  process.exit(1)
}

const domain = process.argv[2] ?? 'support'
const payload = process.env.AUTOMUNAS_BODY ?? (process.argv.slice(3).join(' ') || JSON.stringify({
  id: `evt-${Date.now()}`,
  version: '1',
  text: '买家催发货：请 24h 内回复',
  orderId: 'o-9',
  priority: 'high',
}))

const ts = Math.floor(Date.now() / 1000).toString()
const signature = createHmac('sha256', secret).update(`${ts}.${payload}`).digest('hex')

const res = await fetch(`${base}/webhooks/automunas/${domain}`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-webhook-timestamp': ts,
    'x-webhook-signature': `sha256=${signature}`,
  },
  body: payload,
})

console.log('status:', res.status)
console.log('body:', await res.text())
