// durable/amazon-spapi-native.ts — Amazon SP-API 连接器(v2.7,对齐「取代运营」需求:Phase 1 Amazon)。
// 架构:
//   LWA 认证: refresh_token → access_token(1h 有效,自动刷新+缓存)
//   SP-API 调用: 统一 fetch(transport 可注入,测试离线)
//   操作面: 定价查改 / 库存查改 / 订单查询 / Listing 查询
//   治理: 写操作(setPrice/setInventory)经审批闸;读操作免审;全量审计
// 凭据: LWA refresh_token/client_id/client_secret 经 env 或 credentials-native 注入。
// 零业务: 本模块只做「平台 API 调用与结果透传」,不解释商品/定价语义。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import type { ApprovalGate } from '../extensions/approval-audit.ts'

// ---------------------------------------------------------------------------
// 配置
// ---------------------------------------------------------------------------

export interface SpApiConfig {
  /** LWA refresh token(从 Amazon Developer Console 获取) */
  refreshToken: string
  /** LWA client id */
  clientId: string
  /** LWA client secret */
  clientSecret: string
  /** 卖家 ID(SellerId) */
  sellerId: string
  /** Marketplace ID(缺省 US: ATVPDKIKX0DER) */
  marketplaceId?: string
  /** SP-API 区域端点(缺省 NA) */
  region?: 'na' | 'eu' | 'fe'
  /** Amazon Advertising API(可选,Phase 2) */
  ads?: { clientId: string; clientSecret: string; refreshToken: string; profileId: string }
}

const REGION_ENDPOINTS: Record<string, string> = {
  na: 'https://sellingpartnerapi-na.amazon.com',
  eu: 'https://sellingpartnerapi-eu.amazon.com',
  fe: 'https://sellingpartnerapi-fe.amazon.com',
}

const LWA_TOKEN_URL = 'https://api.amazon.com/auth/o2/token'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export interface SpApiPrice {
  asin: string
  sku: string
  price: number
  currency: string
}

export interface SpApiOrder {
  amazonOrderId: string
  purchaseDate: string
  orderStatus: string
  orderTotal?: { currencyCode: string; amount: string }
  numberOfItemsShipped?: number
  numberOfItemsUnshipped?: number
}

export interface SpApiListingsResult {
  asin: string
  sku: string
  status: string
  price?: number
  quantity?: number
}

export interface SpApiTransport {
  fetch(url: string, init?: RequestInit): Promise<Response>
}

export interface SpApiCredentials {
  refreshToken: string
  clientId: string
  clientSecret: string
  sellerId: string
  marketplaceId: string
  endpoint: string
}

export interface NativeAmazonSpApiService {
  readonly extension: Extension
  /** LWA access token(自动刷新+缓存) */
  getAccessToken(): Promise<string>
  /** 定价 */
  getPricing(asin: string): Promise<SpApiPrice[]>
  /** 设价(写操作,需过审批闸) */
  setPrice(sku: string, price: number, marketplaceId?: string): Promise<{ sku: string; price: number; status: string }>
  /** 库存 */
  getInventory(sku: string): Promise<{ sku: string; fulfilledQuantity: number; reservedQuantity: number }>
  setInventory(sku: string, quantity: number, fulfillmentChannel: 'AMAZON_NA' | 'DEFAULT'): Promise<{ sku: string; quantity: number; status: string }>
  /** 订单 */
  getOrders(createdAfter: string): Promise<SpApiOrder[]>
  /** Listing 查询 */
  getListings(): Promise<SpApiListingsResult[]>
}

// ---------------------------------------------------------------------------
// LWA token 管理
// ---------------------------------------------------------------------------

let cachedToken: { token: string; expiresAt: number } | null = null

async function getLwaAccessToken(creds: SpApiCredentials, fetchImpl: typeof fetch): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token
  const resp = await fetchImpl(LWA_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: creds.refreshToken,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
    }).toString(),
  })
  if (!resp.ok) throw new Error(`LWA token 刷新失败(${resp.status}):${(await resp.text()).slice(0, 200)}`)
  const data = (await resp.json()) as { access_token: string; expires_in: number }
  cachedToken = { token: data.access_token, expiresAt: Date.now() + (data.expires_in - 120) * 1000 }
  return data.access_token
}

// ---------------------------------------------------------------------------
// SP-API 调用封装
// ---------------------------------------------------------------------------

async function spApiCall(
  creds: SpApiCredentials,
  fetchImpl: typeof fetch,
  method: string,
  path: string,
  query?: Record<string, string>,
  body?: unknown,
): Promise<unknown> {
  const token = await getLwaAccessToken(creds, fetchImpl)
  const qp = query ? '?' + new URLSearchParams(query).toString() : ''
  const url = `${creds.endpoint}${path}${qp}`
  const resp = await fetchImpl(url, {
    method,
    headers: {
      'x-amz-access-token': token,
      'content-type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const text = await resp.text()
  if (!resp.ok) throw new Error(`SP-API ${method} ${path} → ${resp.status}:${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : {}
}

// ---------------------------------------------------------------------------
// 服务
// ---------------------------------------------------------------------------

export interface AmazonSpApiOptions {
  config: SpApiConfig
  /** 审批闸门:写操作(setPrice/setInventory)走升级协议 */
  gate?: ApprovalGate
  /** 传输注入(测试离线) */
  fetchImpl?: typeof fetch
}

export function createAmazonSpApi(opts: AmazonSpApiOptions): NativeAmazonSpApiService {
  const creds: SpApiCredentials = {
    refreshToken: opts.config.refreshToken,
    clientId: opts.config.clientId,
    clientSecret: opts.config.clientSecret,
    sellerId: opts.config.sellerId,
    marketplaceId: opts.config.marketplaceId ?? 'ATVPDKIKX0DER',
    endpoint: REGION_ENDPOINTS[opts.config.region ?? 'na'] ?? REGION_ENDPOINTS['na']!,
  }
  const fetchImpl = opts.fetchImpl ?? fetch

  async function guard(tool: string, args: Record<string, unknown>): Promise<void> {
    if (!opts.gate) return
    const decision = await opts.gate.checkWithEscalation({ tool, input: args })
    if (!decision.approved) {
      const hint = decision.escalationHint ? ` ${decision.escalationHint}` : ''
      throw new Error(`审批拒绝(${decision.via}):${decision.reason ?? '写操作需人工确认'}${hint}`)
    }
  }

  async function call(method: string, path: string, query?: Record<string, string>, body?: unknown): Promise<unknown> {
    return spApiCall(creds, fetchImpl, method, path, query, body)
  }

  // ---- 工具面:amazon_* (agent 直接操作 Amazon 平台;晚绑定 serviceRef) ----

  let moduleService: NativeAmazonSpApiService

  const getPricingTool = defineTool({
    name: 'amazon_get_price',
    description: '查 Amazon 商品价格(按 ASIN)',
    parameters: Type.Object({ asin: Type.String({ description: 'ASIN,如 B0ABC12345' }) }),
    async execute(args) {
      const results = await moduleService.getPricing(String(args.asin))
      if (results.length === 0) return { output: [{ type: 'text', text: `[无数据] ASIN ${args.asin}` }] }
      const lines = results.map((r) => `${r.sku}: $${r.price} ${r.currency}`)
      return { output: [{ type: 'text', text: lines.join('\n') }] }
    },
  })

  const setPriceTool = defineTool({
    name: 'amazon_set_price',
    description: '设 Amazon 商品价格(写操作,过审批升级协议;每次新价格需重新握手)',
    parameters: Type.Object({
      sku: Type.String(),
      price: Type.Number({ description: '新价格(USD)' }),
    }),
    async execute(args) {
      const r = await moduleService.setPrice(String(args.sku), Number(args.price))
      return { output: [{ type: 'text', text: `已提交调价 ${r.sku} → $${r.price} (status=${r.status})` }] }
    },
  })

  const getInventoryTool = defineTool({
    name: 'amazon_get_inventory',
    description: '查 Amazon FBA 库存(可售+预留)',
    parameters: Type.Object({ sku: Type.String() }),
    async execute(args) {
      const inv = await moduleService.getInventory(String(args.sku))
      return { output: [{ type: 'text', text: `${inv.sku} 可售:${inv.fulfilledQuantity} 预留:${inv.reservedQuantity}` }] }
    },
  })

  const setInventoryTool = defineTool({
    name: 'amazon_set_inventory',
    description: '设 Amazon 库存数量(写操作,过审批)',
    parameters: Type.Object({
      sku: Type.String(),
      quantity: Type.Number(),
      channel: Type.Optional(Type.String({ description: 'AMAZON_NA(FBA) 或 DEFAULT(FBM),缺省 DEFAULT' })),
    }),
    async execute(args) {
      const r = await moduleService.setInventory(String(args.sku), Number(args.quantity), (args.channel as 'AMAZON_NA' | 'DEFAULT') ?? 'DEFAULT')
      return { output: [{ type: 'text', text: `已提交库存变更 ${r.sku} → ${r.quantity} (status=${r.status})` }] }
    },
  })

  const getOrdersTool = defineTool({
    name: 'amazon_get_orders',
    description: '查 Amazon 近期未发货订单(createdAfter=ISO 日期)',
    parameters: Type.Object({
      createdAfter: Type.String({ description: 'ISO 日期,如 2026-12-01T00:00:00Z' }),
    }),
    async execute(args) {
      const orders = await moduleService.getOrders(String(args.createdAfter))
      if (orders.length === 0) return { output: [{ type: 'text', text: '(无未发货订单)' }] }
      const lines = orders.map((o) => `- ${o.amazonOrderId} ${o.orderStatus} $${o.orderTotal?.amount ?? '?'} 未发:${o.numberOfItemsUnshipped ?? '?'}`)
      return { output: [{ type: 'text', text: `未发货订单 ${orders.length}:\n${lines.join('\n')}` }] }
    },
  })

  const getListingsTool = defineTool({
    name: 'amazon_get_listings',
    description: '查 Amazon 所有在售 Listing(SKU/ASIN/价格)',
    parameters: Type.Object({}),
    async execute() {
      const listings = await moduleService.getListings()
      if (listings.length === 0) return { output: [{ type: 'text', text: '(无在售 Listing)' }] }
      const lines = listings.map((l) => `- ${l.sku} (ASIN:${l.asin}) $${l.price ?? '?'} [${l.status}]`)
      return { output: [{ type: 'text', text: `Listing ${listings.length}:\n${lines.join('\n')}` }] }
    },
  })

  const extension = defineExtension({
    name: 'amazon-spapi',
    tools: [getPricingTool, setPriceTool, getInventoryTool, setInventoryTool, getOrdersTool, getListingsTool],
  })

  // 组装服务对象(工具面经 moduleService 晚绑定引用)
  moduleService = {
    extension,
    async getAccessToken() {
      return getLwaAccessToken(creds, fetchImpl)
    },
    async getPricing(asin: string): Promise<SpApiPrice[]> {
      const data = await call('GET', '/pricing/v0/listings/' + encodeURIComponent(creds.sellerId), {
        MarketplaceIds: creds.marketplaceId,
        Asins: asin,
        ItemCondition: 'New',
      }) as { payload?: Array<{ asin?: string; sku?: string; price?: { listingPrice?: { amount: number; currencyCode?: string } } }> }
      return (data.payload ?? []).map((p) => ({
        asin: p.asin ?? asin,
        sku: p.sku ?? '',
        price: p.price?.listingPrice?.amount ?? 0,
        currency: p.price?.listingPrice?.currencyCode ?? 'USD',
      }))
    },
    async setPrice(sku: string, price: number, marketplaceId?: string): Promise<{ sku: string; price: number; status: string }> {
      await guard('amazon_set_price', { sku, price })
      await call('PATCH', `/listings/2021-01-06/listings/${encodeURIComponent(creds.sellerId)}/${encodeURIComponent(sku)}`, undefined, {
        productType: 'PRODUCT',
        patches: [{
          op: 'replace',
          path: '/attributes/purchasable_offer',
          value: [{ marketplace_id: marketplaceId ?? creds.marketplaceId, price: price.toFixed(2), currency: 'USD' }],
        }],
      })
      return { sku, price, status: 'submitted' }
    },
    async getInventory(sku: string): Promise<{ sku: string; fulfilledQuantity: number; reservedQuantity: number }> {
      const data = await call('GET', '/fba/inventory/v1/summaries', {
        details: 'true',
        granularType: 'ALL',
        marketplaceIds: creds.marketplaceId,
        skus: sku,
      }) as { payload?: { inventorySummaries?: Array<{ inventoryDetails?: { fulfillableQuantity?: number; reservedQuantity?: number } }> } }
      const summary = data.payload?.inventorySummaries?.[0]
      return {
        sku,
        fulfilledQuantity: summary?.inventoryDetails?.fulfillableQuantity ?? 0,
        reservedQuantity: summary?.inventoryDetails?.reservedQuantity ?? 0,
      }
    },
    async setInventory(sku: string, quantity: number, fulfillmentChannel: 'AMAZON_NA' | 'DEFAULT'): Promise<{ sku: string; quantity: number; status: string }> {
      await guard('amazon_set_inventory', { sku, quantity })
      await call('PATCH', `/listings/2021-01-06/listings/${encodeURIComponent(creds.sellerId)}/${encodeURIComponent(sku)}`, undefined, {
        productType: 'PRODUCT',
        patches: [{
          op: 'replace',
          path: '/attributes/fulfillment_availability',
          value: [{ fulfillment_channel: fulfillmentChannel, quantity: quantity }],
        }],
      })
      return { sku, quantity, status: 'submitted' }
    },
    async getOrders(createdAfter: string): Promise<SpApiOrder[]> {
      const data = await call('GET', '/orders/v0/orders', {
        MarketplaceIds: creds.marketplaceId,
        CreatedAfter: createdAfter,
        OrderStatuses: 'Unshipped,PartiallyShipped',
      }) as { payload?: { Orders?: SpApiOrder[] } }
      return data.payload?.Orders ?? []
    },
    async getListings(): Promise<SpApiListingsResult[]> {
      const data = await call('GET', '/listings/2021-01-06/listings/' + encodeURIComponent(creds.sellerId), {
        marketplaceIds: creds.marketplaceId,
        includedData: 'summaries',
      }) as { items?: Array<{ sku?: string; summaries?: Array<{ asin?: string; status?: string; price?: number }> }> }
      return (data.items ?? []).map((item) => ({
        asin: item.summaries?.[0]?.asin ?? '',
        sku: item.sku ?? '',
        status: item.summaries?.[0]?.status ?? 'unknown',
        price: item.summaries?.[0]?.price,
      }))
    },
  }

  return moduleService

  return {
    extension: defineExtension({ name: 'amazon-spapi', tools: [] }),
    async getAccessToken() {
      return getLwaAccessToken(creds, fetchImpl)
    },
    async getPricing(asin: string): Promise<SpApiPrice[]> {
      const data = await call('GET', '/pricing/v0/listings/' + encodeURIComponent(creds.sellerId), {
        MarketplaceIds: creds.marketplaceId,
        Asins: asin,
        ItemCondition: 'New',
      }) as { payload?: Array<{ asin?: string; sku?: string; price?: { listingPrice?: { amount: number; currencyCode?: string } } }> }
      return (data.payload ?? []).map((p) => ({
        asin: p.asin ?? asin,
        sku: p.sku ?? '',
        price: p.price?.listingPrice?.amount ?? 0,
        currency: p.price?.listingPrice?.currencyCode ?? 'USD',
      }))
    },
    async setPrice(sku: string, price: number, marketplaceId?: string): Promise<{ sku: string; price: number; status: string }> {
      await guard('amazon_set_price', { sku, price })
      await call('PATCH', `/listings/2021-01-06/listings/${encodeURIComponent(creds.sellerId)}/${encodeURIComponent(sku)}`, undefined, {
        productType: 'PRODUCT',
        patches: [{
          op: 'replace',
          path: '/attributes/purchasable_offer',
          value: [{ marketplace_id: marketplaceId ?? creds.marketplaceId, price: price.toFixed(2), currency: 'USD' }],
        }],
      })
      return { sku, price, status: 'submitted' }
    },
    async getInventory(sku: string): Promise<{ sku: string; fulfilledQuantity: number; reservedQuantity: number }> {
      const data = await call('GET', '/fba/inventory/v1/summaries', {
        details: 'true',
        granularType: 'ALL',
        marketplaceIds: creds.marketplaceId,
        skus: sku,
      }) as { payload?: { inventorySummaries?: Array<{ inventoryDetails?: { fulfillableQuantity?: number; reservedQuantity?: number } }> } }
      const summary = data.payload?.inventorySummaries?.[0]
      return {
        sku,
        fulfilledQuantity: summary?.inventoryDetails?.fulfillableQuantity ?? 0,
        reservedQuantity: summary?.inventoryDetails?.reservedQuantity ?? 0,
      }
    },
    async setInventory(sku: string, quantity: number, fulfillmentChannel: 'AMAZON_NA' | 'DEFAULT'): Promise<{ sku: string; quantity: number; status: string }> {
      await guard('amazon_set_inventory', { sku, quantity })
      await call('PATCH', `/listings/2021-01-06/listings/${encodeURIComponent(creds.sellerId)}/${encodeURIComponent(sku)}`, undefined, {
        productType: 'PRODUCT',
        patches: [{
          op: 'replace',
          path: fulfillmentChannel === 'AMAZON_NA' ? '/attributes/fulfillment_availability' : '/attributes/fulfillment_availability',
          value: [{ fulfillment_channel: fulfillmentChannel, quantity: quantity }],
        }],
      })
      return { sku, quantity, status: 'submitted' }
    },
    async getOrders(createdAfter: string): Promise<SpApiOrder[]> {
      const data = await call('GET', '/orders/v0/orders', {
        MarketplaceIds: creds.marketplaceId,
        CreatedAfter: createdAfter,
        OrderStatuses: 'Unshipped,PartiallyShipped',
      }) as { payload?: { Orders?: SpApiOrder[] } }
      return data.payload?.Orders ?? []
    },
    async getListings(): Promise<SpApiListingsResult[]> {
      const data = await call('GET', '/listings/2021-01-06/listings/' + encodeURIComponent(creds.sellerId), {
        marketplaceIds: creds.marketplaceId,
        includedData: 'summaries',
      }) as { items?: Array<{ sku?: string; summaries?: Array<{ asin?: string; status?: string; price?: number }> }> }
      return (data.items ?? []).map((item) => ({
        asin: item.summaries?.[0]?.asin ?? '',
        sku: item.sku ?? '',
        status: item.summaries?.[0]?.status ?? 'unknown',
        price: item.summaries?.[0]?.price,
      }))
    },
  }
}

// ---------------------------------------------------------------------------
// env 装配工厂(诚实降级:四件套齐才创建;缺任一 = undefined)
// ---------------------------------------------------------------------------

export interface AmazonSpApiStatus {
  configured: boolean
  missing: string[]
}

export function amazonSpApiEnvStatus(): AmazonSpApiStatus {
  const required: Array<[string, string | undefined]> = [
    ['AR_SPAPI_REFRESH_TOKEN', process.env.AR_SPAPI_REFRESH_TOKEN],
    ['AR_SPAPI_CLIENT_ID', process.env.AR_SPAPI_CLIENT_ID],
    ['AR_SPAPI_CLIENT_SECRET', process.env.AR_SPAPI_CLIENT_SECRET],
    ['AR_SPAPI_SELLER_ID', process.env.AR_SPAPI_SELLER_ID],
  ]
  const missing = required.filter(([, v]) => !v).map(([k]) => k)
  return { configured: missing.length === 0, missing }
}

export function createAmazonSpApiIfConfigured(opts: { gate?: ApprovalGate; fetchImpl?: typeof fetch }): NativeAmazonSpApiService | undefined {
  const status = amazonSpApiEnvStatus()
  if (!status.configured) return undefined
  return createAmazonSpApi({
    config: {
      refreshToken: process.env.AR_SPAPI_REFRESH_TOKEN!,
      clientId: process.env.AR_SPAPI_CLIENT_ID!,
      clientSecret: process.env.AR_SPAPI_CLIENT_SECRET!,
      sellerId: process.env.AR_SPAPI_SELLER_ID!,
      ...(process.env.AR_SPAPI_MARKETPLACE_ID ? { marketplaceId: process.env.AR_SPAPI_MARKETPLACE_ID } : {}),
      ...(process.env.AR_SPAPI_REGION ? { region: process.env.AR_SPAPI_REGION as 'na' | 'eu' | 'fe' } : {}),
    },
    ...(opts.gate ? { gate: opts.gate } : {}),
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
  })
}
