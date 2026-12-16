// durable/own-data.ts — 自研数据端点契约(SAW v2 迁移:从 plugins/own-data.ts 迁入 durable,零 kernel/ 依赖)。
// DataEndpoint = 名称 + 描述 + 所需 key 环境变量 + call;未配 key 时诚实返回「[未配置]」;配了 key 才真调。
// 零业务:端点语义由各 DataEndpoint 自己定义。Cordis 壳(createOwnDataPlugin)留在 plugins/(弃用区);
// durable 装配用 own-data-native.ts(defineExtension 版)。

export type DataEndpoint = {
  name: string
  description: string
  /** 所需 API key 的环境变量名；缺省 = 无需 key（如自建库） */
  envKey?: string
  /** 端点调用：拿到 params + 配置（含 key），返回结构化结果 */
  call: (params: Record<string, unknown>, config: { apiKey?: string }) => Promise<unknown> | unknown
}

// ---------------------------------------------------------------------------
// 示例端点（骨架，等真实 key 填）
// ---------------------------------------------------------------------------

export const ownDataEndpoints: DataEndpoint[] = [
  {
    name: 'amazon_price',
    description: '查亚马逊商品实时价格（自研，用自己的 Amazon PA-API key，不经过 Monid）',
    envKey: 'AMAZON_PA_API_KEY',
    call: async (params) => {
      // TODO: 接 Amazon Product Advertising API v5 GetItems
      // 结构：POST https://webservices.amazon.com/paapi5/getitems + Resources=Offers.Listings.Price
      // 需要 key + secret + associateTag；返回 { asin, price, currency }
      throw new Error(`amazon_price 待接真实端点（ASIN=${String(params.asin ?? '')}）；需配 AMAZON_PA_API_KEY 后实现 HTTP 调用`)
    },
  },
  {
    name: 'company_enrich',
    description: '公司信息 enrichment（域名 → 公司规模/行业/社媒；自研，用自己的 key）',
    envKey: 'CLEARBIT_API_KEY',
    call: async (params) => {
      // TODO: 接 Clearbit Company API 或自建公司库
      // 结构：GET https://company.clearbit.com/v2/companies/find?domain=<domain>
      throw new Error(`company_enrich 待接真实端点（domain=${String(params.domain ?? '')}）；需配 CLEARBIT_API_KEY 后实现 HTTP 调用`)
    },
  },
  {
    name: 'social_monitor',
    description: '社媒/竞品监控（自研，用自己的数据源 key）',
    envKey: 'SOCIAL_MONITOR_API_KEY',
    call: async (params) => {
      // TODO: 接社媒监控源（关键词/品牌/竞品提及）
      throw new Error(`social_monitor 待接真实端点（query=${String(params.query ?? '')}）；需配 SOCIAL_MONITOR_API_KEY`)
    },
  },
]
