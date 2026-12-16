// durable/walmart-api-native.ts — Walmart Marketplace API 连接器(v2.7,取代运营 Phase 2)。
// 架构(与 amazon-spapi 同款):
//   Token API: Basic auth(client_id:client_secret base64) → WM_ACCESS_TOKEN(15min,自动刷新+缓存)
//   API 调用: 统一 fetch(transport 可注入,测试离线)
//   操作面: 价格查改 / 库存查改 / 订单查询 / Item 查询
//   治理: 写操作(setPrice/setInventory)走审批升级协议;读免审;全量审计
// 凭据: WM_CLIENT_ID / WM_CLIENT_SECRET 经 env 注入。
// 零业务: 只做平台 API 调用与结果透传。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import type { ApprovalGate } from '../extensions/approval-audit.ts'

// ---------------------------------------------------------------------------
// 配置与类型
// ---------------------------------------------------------------------------

export interface WalmartApiConfig {
  clientId: string
  clientSecret: string
  /** 渠道类型(缺省 marketplace) */
  channelType?: 'marketplace' | 'wfs'
  /** 市场(缺省 US) */
  market?: string
}

const TOKEN_URL = 'https://marketplace.walmartapis.com/v3/token'
const API_BASE = 'https://marketplace.walmartapis.com'

export interface WalmartPrice { sku: string; price: number; currency: string }
export interface WalmartOrder {
  purchaseOrderId: string
  orderDate: string
  status: string
  customerEmailId?: string
  lines?: Array<{ sku?: string; quantity?: { amount?: string } }>
}
export interface WalmartItem { sku: string; productName?: string; price?: number; publishedStatus?: string }

export interface WalmartApiService {
  readonly extension: Extension
  getToken(): Promise<string>
  getPrice(sku: string): Promise<WalmartPrice | null>
  setPrice(sku: string, price: number, currency?: string): Promise<{ sku: string; price: number; status: string }>
  getInventory(sku: string): Promise<{ sku: string; quantity: number; fulfillmentType: string }>
  setInventory(sku: string, quantity: number, fulfillmentType?: 'SFB' | 'WFS'): Promise<{ sku: string; quantity: number; status: string }>
  getOrders(createdStartDate: string): Promise<WalmartOrder[]>
  getItem(sku: string): Promise<WalmartItem | null>
}

// ---------------------------------------------------------------------------
// Token 管理(Basic auth → WM_ACCESS_TOKEN,15min)
// ---------------------------------------------------------------------------

let cachedToken: { token: string; expiresAt: number } | null = null

async function getWmToken(config: WalmartApiConfig, fetchImpl: typeof fetch): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token
  const basic = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')
  const resp = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'WM_SVC.NAME': 'Walmart Marketplace',
      'WM_QOS.CORRELATION_ID': `ar-agent-${Date.now()}`,
      'WM_MARKET': config.market ?? 'us',
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: 'grant_type=client_credentials',
  })
  if (!resp.ok) throw new Error(`Walmart token 获取失败(${resp.status}):${(await resp.text()).slice(0, 200)}`)
  const data = (await resp.json()) as { access_token?: string; expires_in?: number }
  if (!data.access_token) throw new Error('Walmart token 响应缺 access_token')
  cachedToken = { token: data.access_token, expiresAt: Date.now() + ((data.expires_in ?? 900) - 60) * 1000 }
  return cachedToken.token
}

// ---------------------------------------------------------------------------
// API 调用封装
// ---------------------------------------------------------------------------

async function wmCall(
  config: WalmartApiConfig,
  fetchImpl: typeof fetch,
  method: string,
  path: string,
  query?: Record<string, string>,
  body?: unknown,
): Promise<unknown> {
  const token = await getWmToken(config, fetchImpl)
  const qp = query ? '?' + new URLSearchParams(query).toString() : ''
  const url = `${API_BASE}${path}${qp}`
  const resp = await fetchImpl(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'WM_SVC.NAME': 'Walmart Marketplace',
      'WM_QOS.CORRELATION_ID': `ar-agent-${Date.now()}`,
      'WM_MARKET': config.market ?? 'us',
      'content-type': 'application/json',
      accept: 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const text = await resp.text()
  if (!resp.ok) throw new Error(`Walmart API ${method} ${path} → ${resp.status}:${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : {}
}

// ---------------------------------------------------------------------------
// 服务
// ---------------------------------------------------------------------------

export interface WalmartApiOptions {
  config: WalmartApiConfig
  /** 审批闸门:写操作走升级协议 */
  gate?: ApprovalGate
  /** 传输注入(测试离线) */
  fetchImpl?: typeof fetch
}

export function createWalmartApi(opts: WalmartApiOptions): WalmartApiService {
  const config = opts.config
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
    return wmCall(config, fetchImpl, method, path, query, body)
  }

  // ---- 工具面(晚绑定) ----
  let moduleService: WalmartApiService

  const getPriceTool = defineTool({
    name: 'walmart_get_price',
    description: '查 Walmart 商品价格(按 SKU)',
    parameters: Type.Object({ sku: Type.String() }),
    async execute(args) {
      const p = await moduleService.getPrice(String(args.sku))
      if (!p) return { output: [{ type: 'text', text: `[无数据] SKU ${args.sku}` }] }
      return { output: [{ type: 'text', text: `${p.sku}: $${p.price} ${p.currency}` }] }
    },
  })

  const setPriceTool = defineTool({
    name: 'walmart_set_price',
    description: '设 Walmart 商品价格(写操作,过审批升级协议)',
    parameters: Type.Object({
      sku: Type.String(),
      price: Type.Number(),
      currency: Type.Optional(Type.String({ description: '缺省 USD' })),
    }),
    async execute(args) {
      const r = await moduleService.setPrice(String(args.sku), Number(args.price), args.currency ? String(args.currency) : undefined)
      return { output: [{ type: 'text', text: `已提交调价 ${r.sku} → $${r.price} (${r.status})` }] }
    },
  })

  const getInventoryTool = defineTool({
    name: 'walmart_get_inventory',
    description: '查 Walmart 库存(按 SKU)',
    parameters: Type.Object({ sku: Type.String() }),
    async execute(args) {
      const inv = await moduleService.getInventory(String(args.sku))
      return { output: [{ type: 'text', text: `${inv.sku} 数量:${inv.quantity} 履约:${inv.fulfillmentType}` }] }
    },
  })

  const setInventoryTool = defineTool({
    name: 'walmart_set_inventory',
    description: '设 Walmart 库存(写操作,过审批)',
    parameters: Type.Object({
      sku: Type.String(),
      quantity: Type.Number(),
      fulfillmentType: Type.Optional(Type.String({ description: 'SFB(卖家履约) 或 WFS(Walmart 履约),缺省 SFB' })),
    }),
    async execute(args) {
      const r = await moduleService.setInventory(String(args.sku), Number(args.quantity), (args.fulfillmentType as 'SFB' | 'WFS') ?? 'SFB')
      return { output: [{ type: 'text', text: `已提交库存变更 ${r.sku} → ${r.quantity} (${r.status})` }] }
    },
  })

  const getOrdersTool = defineTool({
    name: 'walmart_get_orders',
    description: '查 Walmart 近期订单(createdStartDate=ISO)',
    parameters: Type.Object({ createdStartDate: Type.String() }),
    async execute(args) {
      const orders = await moduleService.getOrders(String(args.createdStartDate))
      if (orders.length === 0) return { output: [{ type: 'text', text: '(无订单)' }] }
      const lines = orders.map((o) => `- ${o.purchaseOrderId} [${o.status}] 线数:${o.lines?.length ?? '?'}`)
      return { output: [{ type: 'text', text: `订单 ${orders.length}:\n${lines.join('\n')}` }] }
    },
  })

  const getItemTool = defineTool({
    name: 'walmart_get_item',
    description: '查 Walmart Item 详情(按 SKU)',
    parameters: Type.Object({ sku: Type.String() }),
    async execute(args) {
      const item = await moduleService.getItem(String(args.sku))
      if (!item) return { output: [{ type: 'text', text: `[无数据] SKU ${args.sku}` }] }
      return { output: [{ type: 'text', text: `${item.sku} ${item.productName ?? ''} $${item.price ?? '?'} [${item.publishedStatus ?? '?'}]` }] }
    },
  })

  const extension = defineExtension({
    name: 'walmart-api',
    tools: [getPriceTool, setPriceTool, getInventoryTool, setInventoryTool, getOrdersTool, getItemTool],
  })

  moduleService = {
    extension,
    async getToken() {
      return getWmToken(config, fetchImpl)
    },
    async getPrice(sku: string): Promise<WalmartPrice | null> {
      const data = await call('GET', '/v3/prices', { sku }) as { payload?: Array<{ sku?: string; pricing?: Array<{ currentPrice?: { amount?: number; currencyCode?: string } }> }> }
      const entry = data.payload?.find((p) => p.sku === sku)
      if (!entry) return null
      return {
        sku,
        price: entry.pricing?.[0]?.currentPrice?.amount ?? 0,
        currency: entry.pricing?.[0]?.currentPrice?.currencyCode ?? 'USD',
      }
    },
    async setPrice(sku: string, price: number, currency?: string): Promise<{ sku: string; price: number; status: string }> {
      await guard('walmart_set_price', { sku, price })
      await call('PUT', '/v3/price', { sku }, {
        pricing: [{
          currentPrice: { amount: price, currency: currency ?? 'USD' },
        }],
      })
      return { sku, price, status: 'submitted' }
    },
    async getInventory(sku: string): Promise<{ sku: string; quantity: number; fulfillmentType: string }> {
      const data = await call('GET', '/v3/inventory', { sku }) as { payload?: Array<{ sku?: string; quantity?: Array<{ amount?: number; fulfillmentType?: string }> }> }
      const entry = data.payload?.find((p) => p.sku === sku)
      const qty = entry?.quantity?.[0]
      return { sku, quantity: qty?.amount ?? 0, fulfillmentType: qty?.fulfillmentType ?? 'SFB' }
    },
    async setInventory(sku: string, quantity: number, fulfillmentType: 'SFB' | 'WFS'): Promise<{ sku: string; quantity: number; status: string }> {
      await guard('walmart_set_inventory', { sku, quantity })
      await call('PUT', '/v3/inventory', { sku }, {
        quantity: [{ amount: quantity, fulfillmentType: fulfillmentType ?? 'SFB' }],
      })
      return { sku, quantity, status: 'submitted' }
    },
    async getOrders(createdStartDate: string): Promise<WalmartOrder[]> {
      const data = await call('GET', '/v3/orders', { createdStartDate, limit: '50' }) as { list?: { orders?: WalmartOrder[] } }
      return data.list?.orders ?? []
    },
    async getItem(sku: string): Promise<WalmartItem | null> {
      const data = await call('GET', `/v3/items/${encodeURIComponent(sku)}`) as { Item?: { itemName?: string; price?: { amount?: number }; publishedStatus?: string } }
      const item = data.Item
      if (!item) return null
      return { sku, productName: item.itemName, price: item.price?.amount, publishedStatus: item.publishedStatus }
    },
  }

  return moduleService
}

// ---------------------------------------------------------------------------
// env 装配工厂(诚实降级:两件套齐才创建;缺任一 = undefined)
// ---------------------------------------------------------------------------

export interface WalmartApiStatus {
  configured: boolean
  missing: string[]
}

export function walmartApiEnvStatus(): WalmartApiStatus {
  const required: Array<[string, string | undefined]> = [
    ['WM_CLIENT_ID', process.env.WM_CLIENT_ID],
    ['WM_CLIENT_SECRET', process.env.WM_CLIENT_SECRET],
  ]
  const missing = required.filter(([, v]) => !v).map(([k]) => k)
  return { configured: missing.length === 0, missing }
}

export function createWalmartApiIfConfigured(opts: { gate?: ApprovalGate; fetchImpl?: typeof fetch }): WalmartApiService | undefined {
  const status = walmartApiEnvStatus()
  if (!status.configured) return undefined
  return createWalmartApi({
    config: {
      clientId: process.env.WM_CLIENT_ID!,
      clientSecret: process.env.WM_CLIENT_SECRET!,
      ...(process.env.WM_CHANNEL_TYPE ? { channelType: process.env.WM_CHANNEL_TYPE as 'marketplace' | 'wfs' } : {}),
      ...(process.env.WM_MARKET ? { market: process.env.WM_MARKET } : {}),
    },
    ...(opts.gate ? { gate: opts.gate } : {}),
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
  })
}
