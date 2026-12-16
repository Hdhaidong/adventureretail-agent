// test/selftest-amazon-spapi.ts — Amazon SP-API 连接器自测(transport mock,离线)
import { createAmazonSpApi, type SpApiConfig } from '../durable/amazon-spapi-native.ts'
import { ApprovalGate } from '../extensions/approval-audit.ts'

let passed = 0
let failed = 0
function ok(cond: boolean, msg: string): void {
  if (cond) { passed++ } else { failed++; console.log(`FAIL: ${msg}`) }
}

// ---------------------------------------------------------------------------
// mock transport
// ---------------------------------------------------------------------------

interface RecordedRequest {
  url: string
  method: string
  body?: string
  headers?: Record<string, string>
}

const requests: RecordedRequest[] = []
let tokenCalls = 0

function makeMockTransport(responses: Map<string, unknown>): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const urlStr = String(url)
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? init.body : undefined
    const headers: Record<string, string> = {}
    if (init?.headers) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) headers[k] = v
    }
    requests.push({ url: urlStr, method, body, headers })

    // LWA token
    if (urlStr.includes('api.amazon.com/auth/o2/token')) {
      tokenCalls++
      return new Response(JSON.stringify({ access_token: 'mock-at-token', expires_in: 3600 }), { status: 200 })
    }

    // SP-API routes
    for (const [pattern, data] of responses) {
      if (urlStr.includes(pattern)) {
        return new Response(JSON.stringify(data), { status: 200 })
      }
    }
    return new Response('{"errors":[{"code":"NotFound"}]}', { status: 404 })
  }) as typeof fetch
}

// 真 ApprovalGate(headless deny + mock UI 永远同意;升级协议:首拒+原样重试=过)
function makeMockGate(): { gate: ApprovalGate; decisions: number } {
  const gate = new ApprovalGate(() => {}, 'deny')
  gate.require('amazon_set_price', { reason: '调价需人工确认' })
  gate.require('amazon_set_inventory', { reason: '库存变更需人工确认' })
  gate.setUI({ confirm: async () => true })
  return { gate, decisions: 0 }
}

// ---------------------------------------------------------------------------
// config
// ---------------------------------------------------------------------------

const config: SpApiConfig = {
  refreshToken: 'mock-refresh-token',
  clientId: 'mock-client-id',
  clientSecret: 'mock-client-secret',
  sellerId: 'A1MOCKSELLER',
  marketplaceId: 'ATVPDKIKX0DER',
  region: 'na',
}

// ---------------------------------------------------------------------------
// ① getPricing
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/pricing/v0/listings', {
      payload: [{
        asin: 'B0MOCK001',
        sku: 'LED-FLOOD-50W',
        price: { listingPrice: { amount: 29.99, currencyCode: 'USD' } },
      }],
    }],
  ])
  const spApi = createAmazonSpApi({ config, fetchImpl: makeMockTransport(responses) })
  const prices = await spApi.getPricing('B0MOCK001')
  ok(prices.length === 1, 'getPricing 应返回 1 条')
  ok(prices[0]!.sku === 'LED-FLOOD-50W', 'getPricing sku 正确')
  ok(prices[0]!.price === 29.99, 'getPricing 价格正确')
  ok(tokenCalls === 1, 'LWA token 应调用 1 次')
  ok(requests.some((r) => r.url.includes('x-amz-access-token') || (r.headers?.['x-amz-access-token'] !== undefined)), 'SP-API 请求应带 access token header')
}

// ---------------------------------------------------------------------------
// ② setPrice(审批升级协议:首拒 → 原样重试 → UI 过)
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/listings/2021-01-06/listings', {}],
  ])
  const { gate } = makeMockGate()
  const spApi = createAmazonSpApi({ config, gate, fetchImpl: makeMockTransport(responses) })

  // 第一次:升级协议首拒(无原样重试记录)
  let firstError = ''
  try { await spApi.setPrice('LED-FLOOD-50W', 27.99) } catch (e) { firstError = (e as Error).message }
  ok(firstError.includes('审批拒绝'), `setPrice 首次应被升级协议拒绝(实际:${firstError.slice(0, 60)})`)

  // 原样重试:mock UI 放行
  const r = await spApi.setPrice('LED-FLOOD-50W', 27.99)
  ok(r.status === 'submitted', 'setPrice 原样重试应提交成功')

  // 新参数 = 新握手(首拒)
  let secondDenied = false
  try { await spApi.setPrice('LED-FLOOD-50W', 25.99) } catch { secondDenied = true }
  ok(secondDenied, '新价格应触发新握手(拒绝)')

  // 验证 PATCH 请求体
  const patchReq = requests.find((rq) => rq.method === 'PATCH' && rq.url.includes('/listings/'))
  ok(patchReq !== undefined, '应有 PATCH listings 请求')
  if (patchReq?.body) {
    const body = JSON.parse(patchReq.body)
    ok(body.patches?.[0]?.value?.[0]?.price === '27.99', 'PATCH body 价格正确')
  }
}

// ---------------------------------------------------------------------------
// ③ getInventory + setInventory
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/fba/inventory/v1/summaries', {
      payload: { inventorySummaries: [{ inventoryDetails: { fulfillableQuantity: 150, reservedQuantity: 20 } }] },
    }],
    ['/listings/2021-01-06/listings', {}],
  ])
  const { gate } = makeMockGate()
  const spApi = createAmazonSpApi({ config, gate, fetchImpl: makeMockTransport(responses) })

  const inv = await spApi.getInventory('LED-FLOOD-50W')
  ok(inv.fulfilledQuantity === 150, 'getInventory 可售数量正确')
  ok(inv.reservedQuantity === 20, 'getInventory 预留数量正确')

  // setInventory 走升级协议:首拒 → 原样重试 → 过
  let invDenied = false
  try { await spApi.setInventory('LED-FLOOD-50W', 200, 'DEFAULT') } catch { invDenied = true }
  ok(invDenied, 'setInventory 首次应被升级协议拒绝')
  const r = await spApi.setInventory('LED-FLOOD-50W', 200, 'DEFAULT')
  ok(r.status === 'submitted', 'setInventory 原样重试应提交成功')
}

// ---------------------------------------------------------------------------
// ④ getOrders
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/orders/v0/orders', {
      payload: {
        Orders: [
          { amazonOrderId: '111-2223333-4445555', purchaseDate: '2026-12-16T10:00:00Z', orderStatus: 'Unshipped', orderTotal: { currencyCode: 'USD', amount: '59.98' }, numberOfItemsUnshipped: 2 },
        ],
      },
    }],
  ])
  const spApi = createAmazonSpApi({ config, fetchImpl: makeMockTransport(responses) })
  const orders = await spApi.getOrders('2026-12-15T00:00:00Z')
  ok(orders.length === 1, 'getOrders 应返回 1 单')
  ok(orders[0]!.amazonOrderId === '111-2223333-4445555', '订单 ID 正确')
  ok(orders[0]!.orderStatus === 'Unshipped', '订单状态正确')
}

// ---------------------------------------------------------------------------
// ⑤ token 缓存(同 session 内多次调用不重复刷 token)
// ---------------------------------------------------------------------------

{
  const responses = new Map<string, unknown>([
    ['/pricing/v0/listings', { payload: [] }],
  ])
  const transport = makeMockTransport(responses)
  const spApi = createAmazonSpApi({ config, fetchImpl: transport })
  await spApi.getPricing('B0MOCK001')
  await spApi.getPricing('B0MOCK002')
  ok(tokenCalls === 1, 'token 缓存生效(2 次调用只刷 1 次 token)')
}

// ---------------------------------------------------------------------------

console.log(`\nselftest-amazon-spapi: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
