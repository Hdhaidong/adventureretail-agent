# Adventure Retail · 标准 Agent 角色目录（标准仓）

> 把「20 个 agent 角色」从「已定义」推到「可运行」的载体包。
> 只依赖 pi-kernel 的声明式 `AgentDefinition` 类型与 agent-host 机制；**零底座污染**（pi-kernel 仍是纯标准底座）。

---

## 20 个角色（全部，其中 6 个「最快能跑」已烟测）

| # | id | 角色 | 职责 | 指向 skill |
|---|---|---|---|---|
| 1 | `market-researcher` | 市场调研员 | 市场容量/趋势/价格带 | ecom-ops-us/ca/au + buyer-pool-mining |
| 2 | `product-analyst` | 选品分析师 | 品类机会/竞争密度/利润测算 | buyer-pool-mining + ecom-ops-* |
| 4 | `listing-engineer` | Listing 工程师 | 标题/五点/关键词/属性 | ecom-ops-* |
| 6 | `listing-ops` | 上架专员 | SKU 建档/类目映射/属性填充 | ecom-ops-* + supplier-fastener-* |
| 9 | `ads-optimizer` | 广告优化师 | 出价/预算/iROAS/增量归因 | ecom-ops-* |
| 10 | `customer-service` | 客服专员 | 售前/售后/评价维护 | ecom-ops-* |

---

## 怎么装配进 pi-kernel

```ts
import { createKernelApp } from './host/kernel-app.ts'
import { standardAgents } from './host/standard-agents.ts'

const kernel = createKernelApp({
  agents: standardAgents,          // 20 个角色注册为 agent 模板
  // 可选：接 OpenAI 兼容网关，model 字段 = agent id
  openai: { port: 8080, token: process.env.GATEWAY_TOKEN },
})
```

## 模型路由（env 注入，宿主可整体覆盖）

| env | 缺省 |
|---|---|
| `AGENT_MODEL_BASE_URL` | `https://api.openai.com/v1` |
| `AGENT_MODEL_NAME` | `gpt-4o-mini` |
| `AGENT_MODEL_API_KEY` | （无） |

## 治理（每角色）

- `autonomy: draft` —— 写操作一律走审批（草稿闸门/审批闸门）。
- `budget` —— 每角色日请求数/token 硬上限（CostLedger 熔断）。
- `allowedTools` —— 只读工具面 + `data_sync`/`draft_scan`（客服）；写操作不直接放行。

## 待办

- 每角色补一条「端到端验收样例」（给定输入 → 期望产出），写进 `roles/` 目录。
- 在 `capability-ledger.md` 登记，计入唯一能力数字。
