# platform-agents — 全球平台运营 Agent 集合(45 平台 · 13 国)

> **Adventure Retail Agent 平台系列** · 一平台一 agent,通用 skill 层 + 平台适配层

**美国 21 + 国际 24**(加/澳/日/韩/法/德/波/荷/瑞典/西/意/葡 各 2)。架构:`shared.ts` 通用模块(21 模块 SOP 引用)+ 每平台一个 AgentDefinition。

## 🇺🇸 美国(21)

| Agent | 渠道 | API 直连 |
|---|---|---|
| amazon-ops | Amazon.com(FBA/SP-API) | ⚡ 六操作 |
| walmart-ops | Walmart Marketplace | ⚡ 六操作 |
| wayfair-ops | Wayfair(Dropship/CastleGate) | 半自动 |
| target-ops | Target Plus(邀请制) | 半自动 |
| homedepot-ops | Home Depot(认证先行) | 半自动 |
| ebay / tiktok-us / temu / zoro / grainger / msc / fastenal / alibaba-us / costco / macys / lowes / newegg / overstock / houzz / bestbuy / michaels | 长尾与垂直 | 半自动 |

## 🌍 国际(24,知识口径 ⬜ 关键项待核)

| 国家 | Agent | 平台 |
|---|---|---|
| 🇨🇦 加拿大 | amazon-ca-ops · canadian-tire-ops | Amazon.ca(美站同体系)· Canadian Tire(上海办公室入口) |
| 🇦🇺 澳洲 | amazon-au-ops · ebay-au-ops | Amazon.au · eBay.au(EESS 海外主体限制已核) |
| 🇯🇵 日本 | rakuten-ops · amazon-jp-ops | **乐天** · Amazon.jp(日语强制;JCT ⬜) |
| 🇰🇷 韩国 | coupang-ops · gmarket-ops | Coupang · Gmarket(跨境政策变动快 ⬜) |
| 🇫🇷 法国 | amazon-fr-ops · cdiscount-ops | Amazon.fr · Cdiscount(VAT/EPR ⬜) |
| 🇩🇪 德国 | amazon-de-ops · kaufland-ops | Amazon.de(EU 核心)· Kaufland(VAT/EPR/WEEE ⬜) |
| 🇵🇱 波兰 | allegro-ops · amazon-pl-ops | **Allegro**(东欧龙头)· Amazon.pl |
| 🇳🇱 荷兰 | bol-ops · amazon-nl-ops | **bol.com** · Amazon.nl |
| 🇸🇪 瑞典 | amazon-se-ops · fyndiq-ops | Amazon.se · Fyndiq |
| 🇪🇸 西班牙 | amazon-es-ops · elcorteingles-ops | Amazon.es · El Corte Inglés |
| 🇮🇹 意大利 | amazon-it-ops · eprice-ops | Amazon.it · ePrice |
| 🇵🇹 葡萄牙 | worten-ops · fnac-ops | **Worten** · Fnac(法系多国) |

## 数据纪律

- 🇺🇸 美国:✅ 已核验(2026-10-03 channels.md,8 平台)+ 知识口径(13 长尾)
- 🌍 国际:**知识口径**——上架前必须先案头核验渠道事实(费率/VAT/合规),UNVERIFIED 禁报价
- Amazon EU 系(fr/de/pl/nl/se/es/it)共享 FBA EU 网络——一个 agent 适配七站

## 用法

```ts
import { platformAgents } from './platform-agents/index.ts'
const kernel = await createNativeKernelApp({ agents: platformAgents })
```

## License

MIT © 2026 Adventureretail
