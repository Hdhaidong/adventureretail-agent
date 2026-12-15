# pi-kernel

Cordis/dsh 风格的**全插件化微内核**。durable 新核直接运行于官方 [pi-durable](https://github.com/badlogic/pi-mono) 之上(内核 100% 官方源码,升级即跟官方版本);自研模块全部挂 extension 层,不侵入内核。
服务、生命周期、事件、调度、审批闸门 —— 全部由插件驱动,内核只提供机制,**不含任何业务**。

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  宿主: cli-app(code 形态) · brand-app(WebUI 形态) —— 共享同一装配核心   │
└──────────────────────────────▲────────────────────────────────────────────┘
                               │  Extension 契约(pi-durable 官方扩展 API)
┌──────────────────────────────┴────────────────────────────────────────────┐
│  Kernel 微内核                                                             │
│  bus(EventBus)  services(ServiceRegistry)  scheduler(CronScheduler)       │
│  approval(ApprovalGate)  executeTool() ← 单一咽喉点                        │
│  sessions(Session/Turn + rollout + context)   ← codex 会话引擎             │
│  agent.runner(AgentRunner:ReAct 循环)        ← v0.5.0 Agent 运行时        │
└──────────▲──────────────────────────────────────────────▲─────────────────┘
           │  KernelPlugin 契约 (setup/start/stop)         │ POST /hooks/<path>  入站触发
  plugins/: audit-log · tool-gate · exec-policy · data-bus  │ GET  /events       出站订阅(SSE)
           · workflow · model-host · web-console            │ (+ Bearer token)
           · webhook-host · mailer · agent-host             │ POST /v1/chat/completions  OpenAI 端点
           · openai-gateway · demo(演示)                   │ GET  /v1/models            模型发现
  crm-plugin/: store · plugin · web        ← 业务插件样板    ┘
  retail-plugin/: store · plugin · whatnot · web  ← 零售域插件(v0.6.0)
```

**三条总线,各司其职**(v0.4.0,军需官规划落地):

```
EventBus(事件总线)   进程内瞬时广播,fail-loud 与异常隔离,「发生了什么」的协调
DataBus (数据总线)   topic 路由 + JSONL 持久化 + 回放补课,「数据如何流动」的投递
Workflow(流程总线)  声明式状态机 + 守卫 + append-only 历史,「业务如何推进」的裁决
```

四种触发殊途同归(v0.2.0 Gateway 化),事件实时外推(v0.3.0 订阅化):

```
cron 到点 ─┐
漏跑补跑 ─┤
手动 runNow ─┼─→ scheduler.trigger() 统一入口 ─→ execute 链路(防重叠/超时/归档/事件族)
webhook  ─┘                                      └→ tasks/triggered|started|finished|skipped
                                                                  │
                              GET /events?topics=tasks/* ←────────┘(SSE 外推:topic 过滤 + posture 允许清单)
```

## 设计原则(与借鉴来源)

| 机制 | 本内核 | 借鉴来源 |
|---|---|---|
| 插件挂载 | `plugin.setup(ctx)` ≈ Cordis `apply(ctx)` | dsh / Cordis |
| 事件双语义 | `bus.emit`(广播,异常隔离) + `bus.bail`(串行,返回真值即短路) | Cordis `emit` / `bail` |
| 数据总线 | `databus.publish/subscribe/replay`:topic 路由 + JSONL 持久化 + 迟到补课 | 军需官 / OpenClaw 消息流 |
| 流程总线 | `workflow.define/advance`:声明式状态机 + 守卫 + append-only 历史 | 军需官(状态不双写) |
| 会话日志 | rollout append-only JSONL,resume 完全重建 | codex-rs rollout |
| 上下文预算 | ContextTracker + compact 折叠(保护项 / 单摘要锚点) | codex-rs ContextManager |
| 会话模型 | Session/Turn 两层,回合串行,输入输出自动进上下文 | codex-rs Session/Turn |
| 模型客户端 | SSE 流式 + onDelta 增量 + 429 指数退避(Retry-After)+ 400 fail fast | codex-rs ModelClient |
| 声明式策略 | execpolicy:allow/deny/ask,构造期校验,前缀+参数条件 | codex-rs execpolicy |
| UI 即事件投影 | web-console / crm-web:静态面板 + /api 只读投影 + SSE 事件流 | codex-rs 事件溯源 UI |
| 服务 | `services.define/get` + `inject`,懒加载 + 循环依赖检测 + 逆序 dispose | Cordis `ctx.plugin(Service)` |
| 单一咽喉点 | 一切工具调用必经 `kernel.executeTool` | OpenClaw Gateway |
| 触发器体系 | `trigger()` 统一入口:cron/catchup/manual/webhook 四通道殊途同归 | OpenClaw 触发器 |
| 调度 | 单心跳循环驱动全部 cron 任务,防重叠/单次超时/漏跑补跑/lastRun 持久化 | OpenClaw Heartbeat |
| 并发保护 | `maxConcurrentRuns` 全局上限,满载推迟下一拍;`jitterMs` 抖动防同刻雪崩 | OpenClaw |
| 运行归档 | 每次任务运行独立目录 `runs/<task>/<dueAt>-<seq>`,产物可回放 | OpenClaw runs |
| Webhook 入口 | `POST /hooks/<path>` + Bearer token,task/tool 双动作路由 | OpenClaw hooks ingress |
| 事件外推 | `GET /events` SSE 长连接,总线全量事件(含 bail 裁决)按 topic 过滤实时外推 | OpenClaw 数据订阅 |
| posture 管控 | `allowedTopics` 允许清单,越权订阅 403 | QM 安全文件 |
| 邮件通知 | SMTP 外发 + consentGranted 同意门 + MOCK 落盘 + 任务失败自动告警 | nanobot 邮件服务 |
| 审计 | 工具调用与审批决定逐条追加 JSONL,可完整回放 | Semantica「行车记录仪」 |
| 审批闸门 | 写操作需人工确认;无 UI 时默认拒绝 | dsh approval / QM 三档 posture |
| 渠道零录入 | databus `channel.*` → 已知联系人归档时间线,未知自动建线索 | Automanus 数据捕获 |
| 双向链接 | 客户档案 × 跟进记录 × 任务互相关联,时间线聚合 | Macro 双向链接 |
| Agent 模板 | `AgentDefinition` 声明式定义:角色/白名单/自治等级/failover 链/预算,构造期校验 | Automunas 统一 Agent 定义 |
| Agent 运行时 | AgentRunner ReAct 循环:tool_calls → 咽喉点执行 → tool 消息回喂 → 最终回复 | OpenClaw Agent Runtime |
| Agent 委派 | `agent_delegate` 治理化 Agent Mesh:一层嵌套刹车 + 自治单调性 + 预算父子组合 + 血缘审计 | GrokBuild 一层嵌套 + 自研治理 |
| 自治等级 | `observe` 拒写 / `draft` 走审批 / `act` 豁免审批(via:policy 留痕) | Automunas 权限阶梯 |
| 模型 failover | `models[]` 链式降级,主模型失败自动切备用 | OpenClaw model-fallback |
| 成本护栏 | CostLedger 按日预算(requests/tokens),超限拒绝运行 | Automunas 成本控制 |
| 全局熔断 | `agent_pause` 一键暂停全部模型调用,不烧一分钱 | Automunas kill switch |
| OpenAI 端点 | `POST /v1/chat/completions`,model 字段即 agentId,流式 + 会话模式 | OpenClaw openai-http |

**bail 的顺序语义**:监听器按注册顺序串行执行,任何监听器返回非 `undefined` 即短路。
因此「装配顺序 = 优先级」—— 审计插件必须排在闸门之前,才能先于短路看到每次调用;
内核对被拦截的调用额外广播 `tools/blocked`,补全审计闭环。

**同类开源参照**(「开源版 Palantir」生态):Semantica 做图原生的溯源/审计中间件,
KWeaver 做本体驱动的决策智能生态,DeepLynx 做本体数据平台 —— 它们都是平台或中间件;
pi-kernel 不做数据平台,只做 agent 的**机制层**(调度/审批/审计/事件外推),
小到能塞进任何宿主进程,与上述项目的中间件层互补而非竞争。

## 目录

```
kernel/
  types.ts       内核契约(插件/工具/命令/服务/调度/审批)
  events.ts      EventBus:emit 广播 + bail 裁决 + onAny 通配订阅
  services.ts    ServiceRegistry:懒加载 DI、循环检测、逆序 dispose
  scheduler.ts   CronScheduler:统一触发入口 trigger()、并发上限、运行归档、抖动、防重叠、补跑
  approval.ts    ApprovalGate:UI 确认 / headless 策略 / 审计条目
  execpolicy.ts  声明式策略引擎:allow/deny/ask,构造期校验(codex execpolicy)
  kernel.ts      Kernel:生命周期、工具/命令注册、executeTool 咽喉点
  core/          会话引擎(codex-rs 吸收)
    rollout.ts     append-only 会话日志,断点续写,半行容错
    context.ts     ContextTracker:token 预算 + compact 折叠
    turn.ts        Session/Turn:回合串行,超预算自动折叠,resume 重建
    model-client.ts  OpenAI 兼容 SSE 流式 + 工具协议 + 重试 + usage 解析
    agent-runner.ts  Agent 运行时:ReAct 循环 / 自治等级 / failover / 成本护栏 / 熔断
plugins/
  audit-log.ts   审计:JSONL 落盘(pre/blocked/post/approval/tasks/webhook/sse/mailer/agent/ready)
  tool-gate.ts   通用工具闸门:规则化 allow/deny,与审批互补
  exec-policy.ts execpolicy 插件:ask 裁决转审批闸门
  data-bus.ts    数据总线:topic 路由 + JSONL 持久化 + 回放补课
  workflow.ts    流程引擎:声明式状态机 + 守卫 + append-only 历史
  model-host.ts  model.client 服务装配
  web-console.ts web 控制台:面板 + /api 投影 + SSE(UI 即事件订阅者)
  webhook-host.ts  Webhook Gateway:POST /hooks/<path> 入站触发 + GET /events SSE 出站订阅
  mailer.ts      邮件通知:SMTP 外发 / consentGranted 同意门 / MOCK 落盘 / 失败告警
  agent-host.ts  Agent 注册表:agent_run/list/cost_status/pause/resume 工具 + 熔断开关
  openai-gateway.ts  OpenAI 兼容端点:/v1/chat/completions + /v1/models,model 即 agentId
  demo.ts        架构演示:服务+工具+命令+cron+事件的最小骨架(可安全删除)
crm-plugin/      业务插件样板(吸收 Automanus / Comp AI / Macro 三样板)
  store.ts       客户/跟进/任务/渠道消息,时间线聚合,每日简报
  plugin.ts      10 个工具(读免审/写审批)+ 管线流程 + 每日巡检 + 渠道零录入
  web.ts         CRM 面板:统计/看板/时间线 + SSE 实时事件 + token 鉴权
retail-plugin/   零售域插件(v0.6.0:商品/价格/库存/销售/评价/广告)
  store.ts       六类实体(productId 反链)+ 四投影:商品全景/销售统计/异常扫描/每日简报
  plugin.ts      10 个工具(读免审/写审批+改价红线)+ 商品管线 + autoSku + 每日巡检
  whatnot.ts     平台连接器第一块(采集层):GraphQL 拉取→转换→databus 发布,零钥匙
  web.ts         零售面板:统计/管线看板/异常清单/商品全景 + SSE 实时事件 + token 鉴权
host/
  kernel-app.ts  内核装配(代码化插件清单,对标 cordis.yml;支持 webhook/mailer/web/crm/retail/agents/openai 配置)
  brand-app.ts   durable 品牌装配(createDurableBrandApp):code/WebUI 双形态共同装配核心
cli/
  cli-app.ts     code 形态装配:cli 壳直跑官方 durable 内核(零桥接零翻译)
test/
  selftest.ts    架构自测(不依赖 LLM 与 pi,117 项断言)
```

## 快速开始

```bash
npm install
npm test          # 架构自测,全链路断言
npm run typecheck
```

## 双形态使用

code 形态与 WebUI 形态共享同一 durable 底座(`createDurableBrandApp` 装配):

```bash
# code 形态:cli 壳(cli/cli-app.ts),控制台投影默认 8901
npm run cli

# WebUI 形态:品牌控制台(panel/,端口 8900)
npm run brand
```

- 内核 = 官方 pi-durable 直接使用,升级即跟官方版本;自研模块(审批闸门/任务队列/消息网关/数据下达)全部挂 extension 层,不侵入内核
- crm-plugin 经 extensions + writeTools 注入(纯底座 + 能力下发红线),两种形态同一套能力
- 写工具默认 observe 模式拦截,经审批闸门人工确认后执行

## 写一个业务插件

```typescript
import type { KernelPlugin } from '../kernel/types.ts'

export const myPlugin: KernelPlugin = {
  name: 'my-plugin',
  setup(ctx) {
    // 服务:懒加载,首次 get 时实例化
    ctx.services.define('my.client', {
      create: () => ({ call: async () => '...' }),
    })
    // 工具:闭包持有 ctx,经 executeTool 咽喉点(闸门/审批/审计自动生效)
    ctx.tools.register({
      name: 'my_query',
      description: '查询数据',
      parameters: { id: { type: 'string', required: true, description: 'ID' } },
      execute: async (params) => {
        const client = ctx.services.get<{ call(): Promise<string> }>('my.client')
        return { text: await client.call() + String(params.id) }
      },
    })
    // 定时任务:防重叠 + 超时中止 + 漏跑补跑
    ctx.scheduler.schedule(
      { name: 'my-daily', cron: '0 9 * * *' },
      async () => { /* ... */ },
    )
  },
  stop() { /* 释放资源 */ },
}
```

在 `host/kernel-app.ts` 的装配清单里 `kernel.use(myPlugin)` 即完成接入。

## Webhook Gateway(外部触发)

cron 之外,外部系统(电商回调、CI、人工脚本)可通过 HTTP 唤醒内核:

```typescript
const kernel = createKernelApp({
  stateDir: '.pi-kernel-state',
  webhook: {
    port: 8787,
    bind: '127.0.0.1',            // 默认仅本机;暴露公网前务必设置 token
    token: process.env.WEBHOOK_TOKEN,
    routes: [
      // 动作一:触发调度任务(请求体作为 payload 透传 handler)
      { path: 'daily-report', task: 'daily-report' },
      // 动作二:调用工具(静态 params 与请求体同名键合并;闸门/审批/审计全生效)
      { path: 'echo', tool: 'demo_echo', params: { message: '默认值' } },
    ],
  },
})
```

```bash
curl -X POST http://127.0.0.1:8787/hooks/daily-report \
  -H 'Authorization: Bearer <token>' \
  -H 'content-type: application/json' \
  -d '{"shop":"A 店"}'
```

- 认证失败 401,未知路由/方法 404,被闸门拦截的工具 403(`blocked: true`)
- 任务 handler 通过 `run.payload` 拿到请求体,通过 `run.runDir` 拿到本次运行的归档目录
- `run.triggeredBy === 'webhook'`,与 cron/手动触发走完全相同的 execute 链路

## 事件订阅(SSE 外推)

入站触发之外,Gateway 还提供出站订阅:`GET /events` 以 SSE 长连接把内核总线的
**全量事件(含 bail 裁决事件)**按 topic 过滤后实时推给订阅方 —— 看板、群机器人、
或另一个 agent。内核内部由 `bus.onAny()` 通配订阅支撑,emit 与 bail 皆可见。

```typescript
const kernel = createKernelApp({
  webhook: {
    port: 8787,
    token: process.env.WEBHOOK_TOKEN,
    routes: [/* ... */],
    // posture 管控(QM 安全文件式允许清单):仅清单内 topic 可被订阅,越权 403
    allowedTopics: ['tasks/*', 'tools/blocked', 'kernel/ready'],
  },
})
```

```bash
# EventSource 无法自定义请求头,token 可走查询参数
curl -N "http://127.0.0.1:8787/events?topics=tasks/*,tools/blocked&access_token=<token>"
```

- topic 语法:`*` 全量 / `tasks/*` 前缀 / `kernel/ready` 精确,逗号组合
- 连接成功先收到 `event: subscribed` 确认帧;15s 注释帧保活,断线 `retry: 3000` 自动重连
- posture:未配置 `allowedTopics` 时全放行(交给 token 与 127.0.0.1 绑定兜底);配置后请求的 topic 必须逐个落在清单内,否则 403
- `eventsEnabled: false` 可整体关闭订阅端点;订阅行为上报总线进审计
- 内核 stop 时先结束全部订阅流再关监听,不留悬挂连接

## 邮件通知(mailer)

借鉴 nanobot 邮件服务:零依赖 SMTP 客户端 + 同意门 + MOCK 落盘 + 失败告警。

```typescript
const kernel = createKernelApp({
  mailer: {
    smtp: {
      host: 'smtp.example.com',
      port: 587,                    // 465 走隐式 TLS
      username: 'bot@example.com',
      password: process.env.SMTP_APP_PASSWORD,  // 应用密码,非登录密码
    },
    consentGranted: true,           // 同意门:显式 true 才真实外发,否则降级 MOCK
    alertTo: ['boss@example.com'],  // 任务失败自动告警收件人
    subjectPrefix: '[pi-kernel]',
  },
})
```

- **consentGranted 同意门**:SMTP 已配置但未显式授予时自动降级 MOCK,不触碰真实外发
- **MOCK 模式**:未配置 SMTP 或未授予同意,邮件落盘 `<stateDir>/outbox/*.json`,无凭证亦可联调
- **`mailer_send` 工具**:外发是写操作,逐封走审批闸门;其他插件可经 `mailer.transport` 服务编程式发信
- **任务失败自动告警**:订阅 `tasks/finished`(status=error)自动发信 `alertTo`,config 级授权免逐封审批
- 细节:AUTH LOGIN / STARTTLS / 隐式 TLS、RFC 2047 B 编码中文主题、8bit UTF-8 正文、点填充防 DATA 截断
- `mailer/sent | mailer/failed` 事件进审计 JSONL

## CRM 业务插件(样板)

吸收 Automanus(零录入捕获)/ Comp AI(审批策略)/ Macro(双向链接)三样板,
不含行业逻辑,验证「事件总线 + 数据总线 + 流程总线 + 审批闸门 + 事件投影 UI」全链路:

```typescript
const kernel = createKernelApp({
  stateDir: '.pi-kernel-state',
  crm: { staleDays: 14 },                  // 跟进冷却阈值
  crmWeb: { port: 8788, token: 'crm-token' }, // 只读面板 + SSE
})

// 渠道消息零录入:发布到数据总线即自动归档
const databus = kernel.services.get<DataBusService>('databus')
databus.publish('channel.whatsapp', {
  channel: 'whatsapp', direction: 'in',
  contact: '+8613800001111', text: '想了解你们的产品',
})
// 已知联系人 → 归档进时间线;未知联系人 → 自动建新线索(来源标记渠道)
```

- **读免审 / 写审批**:`crm_client_list/get/stats/daily_brief` 免审;
  `crm_client_create/update`、`crm_followup_add`、`crm_task_create/complete`、
  `crm_pipeline_move` 全部走审批闸门
- **销售管线**(`crm.pipeline` 流程):新线索→已接触→已报价→谈判中→已成交/已流失;
  守卫示例:进入「谈判中」需已有报价记录 —— 非法迁移拒绝并上报 `workflow/rejected`
- **每日巡检**:cron 每日 08:00 生成简报(逾期任务 / 跟进冷却 / 新线索积压)落盘 + 事件上报
- **web 面板**(`http://127.0.0.1:8788/?access_token=crm-token`):统计 / 管线看板 /
  待办 / 简报预警 / 客户时间线,SSE 实时刷新;面板不持有状态,刷新即重建

## 零售业务插件(v0.6.0)

零售域插件(商品/价格/库存/销售/评价/广告),照 crm-plugin 契约复制,
验证「平台连接器 → 数据总线 → 业务本体 → 审批闸门 → 事件投影 UI」全链路:

```typescript
const kernel = createKernelApp({
  stateDir: '.pi-kernel-state',
  retail: { safetyStockDefault: 10, reviewWindowDays: 7, salesDropRatio: 0.5 },
  retailWeb: { port: 8789, token: 'retail-token' },  // 只读面板 + SSE
  agents: buildRetailAgentTemplates([{ baseUrl: '...', model: '...' }]),
})

// 平台数据零录入:Whatnot 连接器拉取 → databus → 自动建档分流
const databus = kernel.services.get<DataBusService>('databus')
const connector = new WhatnotConnector({ databus, token: process.env.WHATNOT_TOKEN })
await connector.syncListings()      // listing → product/inventory/price 三路消息
await connector.syncDailyOrders()   // 订单按 SKU×日期聚合为每日销量
// 未知 SKU 自动建档(source=platform-auto),已知 SKU 按 kind 分流进 store
```

- **六类实体 + 四投影**:商品(中心,`prd_`)/价格快照/库存/日销/评价/广告,
  全部 productId 反链;商品全景 / 销售统计(DoD/WoW)/ 异常扫描 / 每日简报
- **读免审 / 写审批**:`retail_product_list/get`、`retail_sales_stats`、
  `retail_anomaly_scan`、`retail_daily_brief` 免审;
  `retail_product_create`、`retail_price_change`、`retail_inventory_restock`、
  `retail_review_reply`、`retail_pipeline_move` 全部走审批闸门
- **改价红线**(双重守卫):降幅 > 20% 必须显式携带 `confirmDeepDiscount: true`
  (工具内硬闸,ParamCondition 无法表达跨字段的相对幅度);旗标进审计 JSONL
- **价格快照不可变**:`listPrice` 只能经 `recordPrice` 追加快照推进,
  `updateProduct` 直接改价被守卫拒绝 —— oldPrice 链完整可回溯
- **商品管线**(`retail.pipeline` 流程):开发中→在售→清仓→下架;
  守卫:上架前需价格 + 库存齐备;清仓下架前需库存清零;紧急下架(在售→下架)无守卫但走审批
- **五类异常扫描**(确定性规则,零模型依赖):断货(error/低库存 warn)/ 差评 /
  价格倒挂 / 广告超耗(error)/ 销售骤降;只扫在售/清仓的可经营态
- **autoSku**:订阅 `retail.ingest` 平台消息,未知 SKU 自动建档 stub,
  按 kind(sales/inventory/price/review)分流落库 —— 对应 CRM autoLead
- **每日巡检**:cron 每日 08:00 简报落盘 `briefs/YYYY-MM-DD.json` +
  预警上 `retail.alert` 数据总线
- **agent 模板**:`retail-analyst`(observe,5 读工具,反幻觉 prompt)/
  `retail-ops`(draft,10 全工具,写全审批)
- **web 面板**(`http://127.0.0.1:8789/?access_token=retail-token`):统计 /
  商品管线看板 / 异常清单 / 简报预警 / 商品全景(价格历史/库存/评价/广告),
  SSE 实时刷新


## Agent 运行时(v0.5.0)

一份声明式模板定义一个 agent(Automunas 统一定义形态),ReAct 循环跑在
`executeTool` 咽喉点之上 —— 工具白名单、审批闸门、审计、成本护栏对 agent 同样生效:

```typescript
const kernel = createKernelApp({
  stateDir: '.pi-kernel-state',
  agents: [
    {
      id: 'crm-assistant',
      role: 'CRM 助手',
      systemPrompt: '你是客户管理助手,善用 CRM 工具回答与推进。',
      allowedTools: ['crm_client_list', 'crm_client_get', 'crm_followup_add'],
      autonomy: 'draft',                    // observe 拒写 / draft 走审批 / act 豁免审批
      models: [                              // failover 链:主模型挂了自动切备用
        { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: process.env.DEEPSEEK_API_KEY },
        { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen3' },
      ],
      maxSteps: 8,
      budget: { requestsPerDay: 200, tokensPerDay: 500_000 },
    },
  ],
})
```

- **ReAct 循环**:模型发起 `tool_calls`(参数 schema 随工具声明下发)→
  经咽喉点执行(闸门/审批/审计全生效)→ 结果以 `tool` 消息回喂 → 直到最终回复;
  `maxSteps` 防失控
- **自治三档**:`observe` 只读(写工具被拒并回喂拒绝原因);`draft` 写操作走审批
  (默认);`act` 豁免审批直执行,审计留痕 `via:policy`
- **成本护栏**:按日预算(requests / tokens)超限拒绝运行,`agent_cost_status` 查余量
- **熔断**:`agent_pause` 一键暂停全部模型调用,`agent_resume` 恢复
- **事件族**:`agent/started | delegated | tool-call | finished | paused | budget-exceeded` 进总线,
  可经 SSE 外推、进审计

## Agent Mesh(v0.7.0)

agent 调 agent 的**治理化委派**:`agent_delegate` 工具让父 agent 把自包含任务委派给
子 agent,子 agent 独立无状态运行、只回传结果摘要 —— 父上下文不被中间过程撑爆。
委派本身就是一个工具调用,走 `executeTool` 咽喉点,闸门/审批/审计同样生效:

- **一层嵌套刹车**:子 agent(委派深度 1)不可再委派,防 agent 环与预算套利;
  深度由 `ToolContext.caller` 携带,AgentRunner 注入,模型不可伪造
- **自治单调性**:子 agent 自治等级不得高于父(`observe ≤ draft ≤ act`),
  作用域只可收紧不可放大 —— observe 的父不可能借委派产出一个 act 的子
- **预算父子组合**:子运行前先做父预算预检(先于任何模型调用);
  运行花费同时计入子账本与父账本,委派不是预算绕道
- **血缘审计**:`agent/delegated` 事件记录 parent/child/depth,与 `agent-tool-call`
  事件族并读即可回放完整 mesh 调用链

```typescript
{
  id: 'retail-ops',
  systemPrompt: '数据归因、深度分析类任务优先委派给 retail-analyst(agent_delegate,任务描述需自包含),基于其回传摘要再决策。',
  allowedTools: [/* 10 个零售业务工具 */ 'agent_list', 'agent_delegate'],
  autonomy: 'draft',
  // ...
}
```

## OpenAI 兼容网关(v0.5.0)

把内核暴露成一个「模型端点」—— **model 字段即 agentId**,Cursor / Continue /
任意 OpenAI 客户端把 baseURL 指过来即可用:

```typescript
const kernel = createKernelApp({
  agents: [/* 同上 */],
  openai: {
    port: 8900,
    token: process.env.OPENAI_GATEWAY_TOKEN,
  },
})
```

```bash
curl http://127.0.0.1:8900/v1/chat/completions \
  -H 'Authorization: Bearer <token>' \
  -H 'content-type: application/json' \
  -d '{"model": "crm-assistant", "stream": true,
       "messages": [{"role": "user", "content": "今天该跟进哪些客户?"}]}'
```

- `stream: true` 走 SSE chunk 帧 + `[DONE]`,非流式聚合返回;usage 透传
- `GET /v1/models` 列出 agent 清单(客户端模型发现)
- `x-session-id: <id>` 请求头开启会话模式:rollout 记账,上下文跨请求延续;
  缺省无状态
- `GET /health` 健康检查

## v1.1.0 新增（PI 路线 · code 模式）

- **业务清单底座** `durable/business-registry.ts`：业务线/状态/阶段/主责/KPI，`/api/businesses` + 面板「业务清单」
- **连接底座** `durable/connections-registry.ts`：账号/渠道/数据源 + 健康巡检，`/api/connections` + 面板「连接」
- **频道 → 任务**：`POST /api/tasks`（仅宿主/UI）+ code 模式 `/task new <频道> <标题>`
- **入站附件**：消息网关把图片/文件原始字节落盘到 `<stateDir>/inbox/<channel>/<date>/`，jsonl 只存元数据；面板显示附件
- **知识包底座** `durable/knowledge-pack.ts`（runtime-knowledge 式）：`knowledge/<pack>/pack.json` + Markdown 条目，版本/完整性/检索；只读 `knowledge_list|search|read`；`AR_KNOWLEDGE=1` 加载
- **站内信 / 系统通知分离** `durable/notification-center.ts`：站内信持久化（未读/已读）+ `notification_list` 只读；系统通知瞬时走 `notification.system`，不落盘
- **Persona 硬规则** `durable/persona.ts`：内置 default/ops/analyst，当前 persona 持久化；切换仅宿主/UI（`/persona <id>`），模型只读 `persona_list`
- **底座 API**：`GET/PUT /api/persona`、`GET /api/knowledge`、`GET /api/knowledge/:pack/:entry`
- **网络钩子** `durable/webhook-gateway.ts`：出站订阅 + HMAC 签名 + 重试/死信；入站 `POST /webhooks/:source` 验签 + 幂等；只读 `webhook_list|delivery_list`
- **业务洞察底座** `durable/insight-engine.ts`：信号→规则（阈值/趋势/停滞/断更）→洞察；只读 `insight_list|insight_rules`；`/api/insights` + `/insights`
- **AutoManus 接入地基** `automunas-plugin/`：事件契约（5 域 + 版本 + 幂等键）、写回幂等、工单/订单/RFQ 状态机与守卫
- **AutoManus 运维地基**：SLA 扫描（超时/临期→任务）、出站路由（企微/钉钉/邮件/JSON + HMAC 签名）
- **AutoManus 业务工具**：`tools.mjs`（工单/订单/RFQ 5 读 5 写，写走审批）、`config.mjs`（宿主 env 凭据，不落盘）
- **AutoManus 多租户**：`tenancy.mjs`（org → stateDir / 连接 id，白名单 + 禁路径穿越）
- **IM 适配器**：`durable/im-adapters.ts`（飞书/企微 验签 + 入站归一 + 出站格式）
- **插件注册表**：`durable/plugin-registry.ts`（本地安装/启停/移除 + `plugin_list`）
- **数据库工作台**：`durable/db-workbench.ts`（SQL/REST 适配器 + 只读守卫 + `db_adapters|db_schema|db_query`）
- **AutoManus 入站闭环**：`POST /webhooks/automunas/:domain`（验签 → 契约 → 幂等 → 建任务）
- **AutoManus REST 客户端**：`automunas-plugin/client.mjs`；配置 `AUTOMUNAS_BASE_URL/TOKEN` 自动装配 10 个业务工具
- **面板新增四页**：知识包（检索/条目）、通知（站内信已读）、Persona（切换）、Webhook（订阅/启停/删除/投递记录）；CRM 未装配时自动隐藏
- **SwiftUI 主题 + 原生客户端**：Web 面板改为 Apple 风格（SF 字体/圆角/材质/胶囊控件）；`clients/swiftui/`（macOS 13+）覆盖概览/任务/通知/Webhook/Persona/知识包/洞察
- **中国制造网业务插件** `mic-plugin/`（opt-in）：四条管线 + 六类异常 + 19 工具；业务清单默认留空（非业务化）
- **DSH 路线适配** `dsh-plugin/`：Cordis 插件（23 工具 / 写审批 / 系统提示词）+ **通用 Agent 面板 `/agent-dsh`**（托管 PI 面板，继承业务/连接/知识包/通知/Persona/Webhook/洞察）
- **code 模式命令**：`/business` `/connections` `/mic` `/task` `/knowledge` `/notifications` `/persona` `/insights`；`npm run cli` 默认 = 非业务化底座（`AR_CRM=1` / `AR_MIC=1` / `AR_KNOWLEDGE=1` 开启）
- **验证**：`npm test` 全量链 + 13 套新自测（24/20/18/18/23/18/14/21/12/12/24/19/35 项）；`npm run typecheck` 0 错误

## 安全模型(三层)

1. **工具闸门**(策略层):`tools/pre-execute` 上的 bail 监听器,规则化 allow/deny,回答「策略允不允许」
2. **审批闸门**(人的层面):`requiresApproval` 的工具执行前必须确认;交互模式弹 `ctx.ui.confirm`,headless 默认拒绝;
   agent 的自治等级在此收口 —— `observe` 拒写、`draft` 走审批、`act` 豁免留痕
3. **审计**(事后层):每次 pre / blocked / post / approval 决定都进 JSONL,`seq` 单调递增,可完整回放

## 状态

- [x] 内核五件套:事件总线 / 服务注册 / cron 调度 / 审批闸门 / 插件宿主
- [x] bail 语义对齐 Cordis(装配顺序即优先级)
- [x] 桥接宿主:pi 扩展 ↔ 内核(工具/命令/UI 审批/生命周期)
- [x] 触发器体系:`trigger()` 统一入口(cron/catchup/manual/webhook)+ 并发上限 + 运行归档 + 抖动
- [x] Webhook Gateway:`POST /hooks/<path>` 认证/路由/双动作,task/tool 皆走咽喉点
- [x] 事件订阅:`GET /events` SSE 外推,topic 过滤 + `allowedTopics` posture 管控
- [x] 邮件通知:SMTP 外发 + consentGranted 同意门 + MOCK 落盘 + 任务失败自动告警
- [x] Codex 吸收层:rollout 会话日志 / context 预算折叠 / Session-Turn / 模型客户端 / execpolicy / web 控制台
- [x] 数据总线:topic 路由 + JSONL 持久化 + 回放补课
- [x] 流程引擎:声明式状态机 + 守卫 + append-only 推进历史
- [x] CRM 业务插件样板:10 工具(读免审/写审批)+ 销售管线 + 渠道零录入 + 每日巡检 + web 面板
- [x] Agent 运行时:声明式模板 + ReAct 循环 + 自治三档 + failover 链 + 成本护栏 + 熔断
- [x] Agent Mesh:`agent_delegate` 治理化委派(一层嵌套刹车 / 自治单调性 / 预算父子组合 / 血缘审计)
- [x] OpenAI 兼容网关:/v1/chat/completions(model 即 agentId)+ /v1/models + 会话模式
- [x] 架构自测(无需 LLM):`npm test` 全量链(8 套既有 + 5 套 v1.1.0 新增)
- [ ] 其他业务插件(TikTok 投放连接器、日报技能)按同一契约接入
- [ ] 其他驱动器宿主(CLI / 队列)
