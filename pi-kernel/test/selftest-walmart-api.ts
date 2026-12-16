// test/selftest-walmart-api.ts — Walmart Marketplace API 连接器自测(transport mock,离线)
import { createWalmartApi, type WalmartApiConfig } from '../durable/walmart-api-native.ts'
import { ApprovalGate } from '../extensions/approval-audit.ts'

let passed = 0
let failed = 0
function ok(cond: boolean, msg: string): void {
  if (cond) { passed++ } else { failed++; console.log(`FAIL: ${msg}`) }
}

// ---------------------------------------------------------------------------
// mock transport
// ---------------------------------------------------------------------------

const requests: Array<{ url: string; method: string; body?: string; headers: Record<string, string> }> = []
let tokenCalls = 0

function makeMockTransport(responses: Map<string, unknown>): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const urlStr = String(url)
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? init.body : undefined
    const headers: Record<string, string> = {}
    if (init?.headers) for (const [k, v] of Object.entries(init.headers as Record<string, string>)) headers[k] = v
    requests.push({ url: urlStr, method, body, headers })

    if (urlStr.includes('/v3/token')) {
      tokenCalls++
      return new Response(JSON.stringify({ access_token: 'mock-wm-token', expires_in: 900 }), { status: 200 })
    }
    for (const [pattern, data] of responses) {
      if (urlStr.includes(pattern)) return new Response(JSON.stringify(data), { status: 200 })
    }
    return new Response('{"errors":[]}', { status: 404 })
  }) as typeof fetch
}

function makeMockGate() {
  const gate = new ApprovalGate(() => {}, 'deny')
  gate.require('walmart_set_price', { reason: '调价需人工确认' })
  gate.require('walmart_set_inventory', { reason: '库存变更需人工确认' })
  gate.setUI({ confirm: async () => true })
  return gate
}

const config: WalmartApiConfig = {
  clientId: 'mock-wm-client',
  clientSecret: 'mock-wm-secret',
  channelType: 'marketplace',
  market: 'us',
}

// ---------------------------------------------------------------------------
// ① getPrice
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/v3/prices', {
      payload: [{ sku: 'LED-FLOOD-50W', pricing: [{ currentPrice: { amount: 39.99, currencyCode: 'USD' } }] }],
    }],
  ])
  const wm = createWalmartApi({ config, fetchImpl: makeMockTransport(responses) })
  const p = await wm.getPrice('LED-FLOOD-50W')
  ok(p !== null, 'getPrice 应返回数据')
  ok(p!.price === 39.99, 'getPrice 价格正确')
  ok(p!.currency === 'USD', 'getPrice 币种正确')
  ok(tokenCalls === 1, 'Walmart token 应调用 1 次')
}

// ---------------------------------------------------------------------------
// ② setPrice(审批升级协议)
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/v3/price', {}],
  ])
  const gate = makeMockGate()
  const wm = createWalmartApi({ config, gate, fetchImpl: makeMockTransport(responses) })

  let denied = false
  try { await wm.setPrice('LED-FLOOD-50W', 34.99) } catch { denied = true }
  ok(denied, 'setPrice 首次应被升级协议拒绝')

  const r = await wm.setPrice('LED-FLOOD-50W', 34.99)
  ok(r.status === 'submitted', 'setPrice 原样重试应提交成功')

  const putReq = requests.find((rq) => rq.method === 'PUT' && rq.url.includes('/v3/price'))
  ok(putReq !== undefined, '应有 PUT /v3/price 请求')
  if (putReq?.body) {
    const body = JSON.parse(putReq.body)
    ok(body.pricing?.[0]?.currentPrice?.amount === 34.99, 'PUT body 价格正确')
  }
  ok(putReq?.headers.Authorization?.startsWith('Bearer ') === true, 'PUT 应带 Bearer token')
  ok(putReq?.headers['WM_MARKET'] === 'us', 'PUT 应带 WM_MARKET 头')
}

// ---------------------------------------------------------------------------
// ③ getInventory + setInventory
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/v3/inventory', {
      payload: [{ sku: 'LED-FLOOD-50W', quantity: [{ amount: 300, fulfillmentType: 'SFB' }] }],
    }],
  ])
  const gate = makeMockGate()
  const wm = createWalmartApi({ config, gate, fetchImpl: makeMockTransport(responses) })

  const inv = await wm.getInventory('LED-FLOOD-50W')
  ok(inv.quantity === 300, 'getInventory 数量正确')
  ok(inv.fulfillmentType === 'SFB', 'getInventory 履约类型正确')

  let denied = false
  try { await wm.setInventory('LED-FLOOD-50W', 500, 'WFS') } catch { denied = true }
  ok(denied, 'setInventory 首次应被拒绝')
  const r = await wm.setInventory('LED-FLOOD-50W', 500, 'WFS')
  ok(r.status === 'submitted', 'setInventory 原样重试应提交成功')
}

// ---------------------------------------------------------------------------
// ④ getOrders
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/v3/orders', {
      list: { orders: [{ purchaseOrderId: 'WM-PO-12345', orderDate: '2026-12-16T09:00:00Z', status: 'Created', lines: [{ sku: 'LED-FLOOD-50W', quantity: { amount: '2' } }] }] },
    }],
  ])
  const wm = createWalmartApi({ config, fetchImpl: makeMockTransport(responses) })
  const orders = await wm.getOrders('2026-12-15T00:00:00Z')
  ok(orders.length === 1, 'getOrders 应返回 1 单')
  ok(orders[0]!.purchaseOrderId === 'WM-PO-12345', '订单 ID 正确')
}

// ---------------------------------------------------------------------------
// ⑤ getItem + token 缓存
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/v3/items', { Item: { itemName: '50W LED Flood Light', price: { amount: 39.99 }, publishedStatus: 'PUBLISHED' } }],
    ['/v3/prices', { payload: [] }],
  ])
  const transport = makeMockTransport(responses)
  const wm = createWalmartApi({ config, fetchImpl: transport })
  const item = await wm.getItem('LED-FLOOD-50W')
  ok(item !== null, 'getItem 应返回数据')
  ok(item!.publishedStatus === 'PUBLISHED', 'getItem 发布状态正确')
  await wm.getPrice('LED-FLOOD-50W')
  await wm.getPrice('LED-FLOOD-50W')
  ok(tokenCalls === 1, 'token 缓存生效(3 次调用只刷 1 次)')
}

// ---------------------------------------------------------------------------

console.log(`\nselftest-walmart-api: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
