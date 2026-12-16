// scripts/seed-demo.mjs — 面板演示数据播种（连接 + 任务），写入口仅宿主/UI
// 用法：node scripts/seed-demo.mjs [baseUrl]
const base = process.argv[2] ?? 'http://127.0.0.1:8901'

const connections = [
  { name: 'WhatsApp', kind: 'im', account: 'wa***@business', status: 'connected', healthy: true },
  { name: '企业微信', kind: 'im', account: 'wecom***', status: 'connected', healthy: true },
  { name: 'Slack', kind: 'im', account: '#sales', status: 'pending', healthy: false },
  { name: '企业邮箱', kind: 'email', account: 'sales@example.com', status: 'connected', healthy: true },
]

const tasks = [
  {
    title: '频道跟进：WhatsApp',
    instructions: '[channel:whatsapp] 处理来自 WhatsApp 的询盘：Ali Hassan 10 台挖掘机',
  },
  {
    title: '询盘报价：太阳能路灯 500 套',
    instructions: '对 Mike Chen（美国）的 500 套太阳能路灯报价，48h 内回复',
  },
]

for (const connection of connections) {
  const res = await fetch(`${base}/api/connections`, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(connection),
  })
  if (!res.ok) console.log('connection failed', connection.name, res.status)
}
for (const task of tasks) {
  const res = await fetch(`${base}/api/tasks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(task),
  })
  if (!res.ok) console.log('task failed', task.title, res.status)
}

// 消息网关收发样例（仅宿主/UI；AI 外发走 draft-gate）
const messages = [
  { channel: 'whatsapp', direction: 'in', text: '请报 10 台 2 吨挖掘机 FOB 价' },
  { channel: 'whatsapp', direction: 'out', text: '已收到，今天内发正式报价' },
  { channel: 'wecom', direction: 'in', text: '样品什么时候能寄？' },
  { channel: 'slack', direction: 'in', text: 'solar street light 500 sets, target $78' },
]
for (const message of messages) {
  const res = await fetch(`${base}/api/channels/${message.channel}/message`, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ text: message.text, direction: message.direction }),
  })
  if (!res.ok) console.log('message failed', message.channel, res.status)
}

console.log('seeded:', connections.length, 'connections,', tasks.length, 'tasks,', messages.length, 'messages')
