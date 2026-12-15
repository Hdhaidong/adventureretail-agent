# CRM 三模块详细设计 v1 —— 洞察 / 规则 / 经理

- 设计日期：2026-10-20
- 状态：**设计文档先行，评审后落码**（用户 2026-10-20 拍板）
- 需求来源（用户原话）：「洞察 规则 经理 这个要详细 参考竞品」；经理模块语义确认（用户原话）：「AI 智能体经理, 还有规则, 管理者驾驶舱」
- 竞品基线：AutoManus 调研报告 v6（2026-10-19，十二路信息源）+ 效益评估（2026-10-19）
- 现状基线：pi-kernel 265 项全量测试无回退 + e2e 17/17；HEAD b318894
- 载体：全部落在 `crm-plugin`（插件层），符合纯底座红线

---

## 〇、三模块总览与依赖关系

```
┌─────────────────────────────────────────────────────────────┐
│                    经理模块（本设计新增核心）                    │
│  AI 智能体经理(Agent 实体化) + 规则联动 + 管理者驾驶舱            │
└──────────────┬──────────────────────────┬────────────────────┘
               │ Agent 实体 + per-agent 覆盖 │ KPI 聚合 / 预警展示
               ▼                          ▼
┌──────────────────────────┐  ┌──────────────────────────────┐
│      规则模块（深化）       │  │       洞察模块（深化）          │
│ PK-2 四触发 + PK-3 配置继承 │←─│ CRM-1 网站洞察 + 保温 + 温度    │
│ + Alerts 事件规则(新)      │  │ + 访客资产化 + 导入清洗(关联)    │
└──────────┬───────────────┘  └───────────────┬──────────────┘
           │ 草稿(一律 pending)                │ 业务洞察数据源
           ▼                                  ▼
┌─────────────────────────────────────────────────────────────┐
│        PK-1 审批闸门(已有,179 基线) → outbox 投递              │
└─────────────────────────────────────────────────────────────┘
```

**依赖顺序（工程实施序，非文档章节序）**：经理模块的 Agent 实体化是 PK-3 per-agent 覆盖的前置；规则模块的 Alerts 事件规则是驾驶舱预警中心的数据源；洞察模块的访客视图/导入清洗相对独立可并行。

**推荐里程碑**：

| 里程碑 | 内容 | 依赖 |
|--------|------|------|
| M1 | Agent 实体化 + ManagerSettings 骨架（经理模块 §3.1） | 无 |
| M2 | PK-3 配置继承 + 规则 scope 扩展 + Alerts 事件规则（规则模块 §2.2-2.4） | M1 |
| M3 | 管理者驾驶舱 WebUI + KPI 投影（经理模块 §3.3）+ PK-5 预览沙盒 | M1/M2 |
| M4 | 访客资产化视图（PK-6）+ 洞察刷新调度（洞察模块 §1.2）+ CRM-2 导入清洗 | 可并行 |

---

## 一、洞察模块（Insight）详细设计

### 1.1 现有能力盘点（已落地，265 基线内）

| 能力 | 实现 | 竞品对齐点 |
|------|------|-----------|
| 网站洞察记录 | `CrmWebsiteInsight`（url/products/signals/summary，`crm_insight_record` 工具，AI 会话产出、底座不做网络抓取） | AutoManus「记忆构建」结构化客户全景 |
| 产品连接 | `matchOffers()` 纯函数：洞察 products × 目录 keywords 双向 includes，只对 enabled 条目匹配 | —（自有创新：洞察→可推销产品的自动连接） |
| 保温工作流 | `CrmNurturePlan`（D0 首触 / D+3 跟进 / D+7 邀约，`crm_nurture_generate`，首触草稿经 PK-1 入队） | AutoManus 跟进队列（775 条）的同构物，但我们带审批闸门 |
| 温度四态 | `clientTemperature()` 纯函数：hot(<24h) / waiting(外发≥3天未回) / cooling(≥7天) / warm；终态一律 warm | AutoManus 温度驱动行动（非展示指标） |
| 访客资产化（骨架） | `kind: 'visitor'` + `crm_visitor_upgrade`（visitor→lead，事件 `crm.client.upgraded`） | AutoManus 访客视图（成熟即升级） |
| 洞察+产品 CRUD | `crm_insight_record` / `crm_offer_add` / `crm_offer_remove`（写经审批）；`crm_client_view` 聚合 | — |

### 1.2 深化设计

#### 1.2.1 洞察信号结构化（signals 增强驱动规则联动）

现状 `signals: string[]` 为自由文本。深化为**结构化信号标签 + 自由文本备注**：

```typescript
/** 洞察信号标签(封闭枚举,规则联动的触发词;文本备注仍走 summary) */
export type CrmInsightSignal =
  | 'new_product'      // 新品上架 → 联动:重新跑 matchOffers + 生成产品连接草稿
  | 'promotion'        // 清仓促销 → 联动:推荐促销适配品类
  | 'hiring'           // 招聘中(业务扩张信号) → 联动:保温话术升级
  | 'redesign'         // 网站改版(品牌投入信号)
  | 'other'
```

- `CrmWebsiteInsight` 扩展：`signalTags?: CrmInsightSignal[]`（可选，零破坏；旧数据缺省视为 other）
- **联动语义**：`new_product` 信号入库时（`crm_insight_record` 执行后），扫描器下一轮对该客户自动重跑 `matchOffers`，命中新目录条目则生成「产品更新通知」草稿（走 PK-1）。规则定义在规则模块（§2.4 事件规则），洞察模块只提供信号源
- 竞品映射：AutoManus「Competitor mentioned / Negative sentiment」的事件识别思路——我们把**事件识别留在 AI 会话层**（Agent 观察网站时打标签），插件只做「标签 → 规则 → 草稿」路由，符合纯底座红线

#### 1.2.2 洞察刷新调度（Proactive 对齐）

AutoManus 有 Proactive BMA pings（主动探测）。我们不做底座网络抓取，对齐方式：

- 复用 CRM-3 已验证的定时模式（`dailyBrief` 幂等建 cron 任务 + `[draft_scan:<kind>]` 标记委派宿主 executor）
- 新增 `insightRefresh` 选项：`everyDays`（默认 14，可按 ManagerSettings 全局配 / per-agent 覆盖）
- 到期任务 instructions 携带 `[insight_refresh:<clientId>]` 标记 → 宿主 executor 驱动 Agent 会话重新洞察该客户网站 → Agent 调 `crm_insight_record` 记录新洞察（写经审批）
- 产物链：新洞察 → matchOffers 重跑 → 新命中 → 规则模块草稿

#### 1.2.3 访客资产化视图（PK-6，P2 → 本设计纳入 M4）

- 现状：visitor 是 kind 值，但无独立视图与成熟度判定
- 新增 `visitorView()` 聚合（纯函数）：

```typescript
interface CrmVisitorView {
  id: string
  name: string
  source?: string
  firstSeenAt: string
  interactions: number          // 互动累计(渠道来件 + 跟进记录数)
  daysSinceFirst: number
  /** 成熟度: ripe(可升级) / growing(观察中) / dormant(休眠) */
  maturity: 'ripe' | 'growing' | 'dormant'
}
```

- 成熟度判定参数化（ManagerSettings 扩展，见 §3.1.2）：`visitorRipeInteractions`（默认 3 次）/ `visitorRipeDays`（默认 7 天）
- `maturity === 'ripe'` 时驾驶舱访客视图给出「升级为线索」建议按钮（调 `crm_visitor_upgrade`，已有）
- 竞品映射：AutoManus「未转化流量单独视图持续观察，成熟即升级」

#### 1.2.4 CRM-2 数据导入清洗层（关联提及，独立排期）

竞品弱点反向输入（效益评估 §1.2）：AutoManus CSV 导入无清洗层，脏数据直接入库。CRM-2 规格要点：

- `crm_import_preview`（读，免审）：解析 + 清洗预览（字段校验报告：必填缺失/枚举非法/邮箱格式/重复检测），**不入库**
- `crm_import_commit`（写，经审批）：仅提交预览报告中合法行；冲突策略参数（skip/overwrite）
- 与洞察模块关系：导入的客户 `website` 字段是洞察入口，导入时校验 URL 格式即可为洞察链路供数

---

## 二、规则模块（Rules）详细设计

### 2.1 现有能力盘点（已落地 PK-2，265 基线内）

| 能力 | 实现 | AutoManus 对齐 |
|------|------|---------------|
| 四类触发 | `FollowupTrigger = 'going_cold' \| 'reply_owed' \| 'stalled' \| 'overdue'` | Going cold / Reply owed / Stalled / Overdue（四状态分类，v6 §3.1） |
| 参数化阈值 | `thresholdDays`（缺省 14/3/7/1 按触发类型） | Mark deals stale after N days |
| 防骚扰双闸 | `quietDays`（静默窗，默认 3）+ `maxAttempts`（每客户每规则上限，默认 3，真实跟进后清零） | Max attempts within window of N days |
| 变量模板 | `subject`/`body` 模板 + draft-gate renderTemplate | `Hi {name}…` 变量渲染 |
| 扫描器 | task-queue cron + `[draft_scan:crm.followup]` 标记（每 N 小时） | Auto-send every 6 hours（周期扫描器） |
| 审批链 | 命中 → 草稿 pending → PK-1 人工审批 → outbox | 待审 → 人工确认 → 发送（v3 取证） |
| 规则 CRUD | `crm_rule_add/update/remove`（写经审批）+ attempts 记账 | — |

### 2.2 PK-3 配置继承模型（三层，本模块核心深化）

AutoManus v6 两大实证：①Manager settings 是**宿主配置的业务策略**而非逐条 cron（§2.3）；②「全局默认 → per-agent 覆盖」继承模型在其产品中三处同构出现（§2.5）。设计三层继承：

```
CrmManagerSettings(全局默认,宿主配置)
        ↓ 覆盖(undefined = 继承上层)
CrmAgent.settings(per-Agent 覆盖,经理模块 §3.1)
        ↓ 覆盖(undefined = 继承上层)
CrmClient 级排除(规则 stages 限定 + 线索级 opt-out)
```

**解析纯函数**（可注入测试）：

```typescript
interface ResolvedSettings {
  followupsEnabled: boolean      // 是否进入跟进扫描
  autoSendEveryHours: number     // 扫描器周期(默认 6,对齐实测)
  staleDays: number              // stale 阈值(默认 14)
  maxAttempts: number            // 窗口内上限(默认 3)
  briefEnabled: boolean
  briefHourUtc: number           // 1-23 整点(对齐 Brief hour UTC)
  alertNegativeSentiment: boolean
  alertCompetitorMentioned: boolean
  alertDealClosed: boolean
  alertProactive: boolean
}

function resolveSettings(
  global: CrmManagerSettings,
  agent?: CrmAgent['settings'],   // 未绑定 Agent 的线索直接用全局
): ResolvedSettings
```

- **一键回归语义**：per-agent 覆盖值置 `undefined` 即回归全局（对齐 AutoManus「Follow general again」），不做删除操作，天然幂等
- 工具面：`crm_settings_get`（读）/ `crm_settings_update`（写，经审批，仅宿主语义上应使用但机制上仍走闸门）+ `crm_agent_settings_update`（写，per-agent 覆盖）
- 红线校验：阈值数值校验（hourUtc 1-23 / everyHours ≥1 / staleDays ≥1）在 store 层拒绝非法值

### 2.3 规则归属扩展（scope）

`CrmFollowupRule` 扩展两个可选字段（零破坏）：

```typescript
/** 规则归属:global 全局(缺省,兼容现状) / agent 归属某 Agent 只扫其绑定线索 */
scope?: 'global' | 'agent'
/** scope=agent 时必填:归属 Agent id */
agentId?: string
```

- 扫描器过滤逻辑：`scope=global` 的规则扫全部线索；`scope=agent` 的规则只扫 `client.agentName === agent.name` 的线索
- 竞品映射：AutoManus Per-agent follow-ups 每 Agent 独立开关组——我们的超集：既可全局规则 + Agent 开关（§2.2 followupsEnabled），也可 Agent 专属规则（如「Walmart 专属低价催复话术」）

### 2.4 Alerts 事件规则（新增，四类对齐实测）

AutoManus 四类事件警报（v6 §2.4）：Negative sentiment / Competitor mentioned / Deal closed / Proactive BMA pings。设计为**事件路由规则**：

```typescript
/** 警报事件类型(封闭枚举,对齐 AutoManus 四类) */
export type CrmAlertKind =
  | 'negative_sentiment'   // 负面情绪(客户不满)
  | 'competitor_mentioned' // 竞品提及
  | 'deal_closed'          // 成交简报
  | 'proactive_ping'       // 主动探测(洞察刷新等)

/** 警报记录(事件已发生的事实,由 AI 会话/宿主产出;插件只存证+路由) */
interface CrmAlert {
  id: string
  kind: CrmAlertKind
  clientId?: string
  agentId?: string
  detail: string
  at: string
  /** 通知草稿 id(若 resolveSettings 对应开关开启则生成) */
  draftId?: string
}
```

- **事件产出来源（红线关键）**：情绪判定/竞品识别等 AI 语义判断**不进插件**——由 Agent 会话分析渠道消息后调用 `crm_alert_record`（写，经审批）存证；插件只做「事件存证 → 按 resolveSettings 开关 → 生成通知草稿（pending）→ 驾驶舱展示」
- `deal_closed` 特殊处理：stage 迁移到「已成交」时由 store 自动产生事件（确定性判定，无需 AI），生成成交简报草稿
- 工具面：`crm_alert_record`（写）/ `crm_alert_list`（读，按 kind/client/未读过滤）
- 事件面：`crm.alert.recorded`（DataBus topic，SSE 直达驾驶舱预警中心）

### 2.5 模板变量字典扩展

现有渲染变量以 draft-gate renderTemplate 为基础，扩展 CRM 上下文变量：

| 变量 | 来源 | 示例 |
|------|------|------|
| `{name}` | client.name | 甲公司 |
| `{company}` | client.company | 甲国际贸易 |
| `{stage}` | client.stage | 已报价 |
| `{days}` | candidate.days（触发判定天数） | 7 |
| `{product}` | 最近洞察 products[0] | 户外家具 |
| `{matched}` | matchOffers 命中目录名 join | 露台系列/灯具系列 |
| `{agent}` | 绑定 Agent name | Walmart Assistant |

- 渲染失败（变量缺失）策略：保留原占位符不炸（fail open），草稿审批时人工可见——对齐 PK-1「草稿生成失败只记账不阻断」

---

## 三、经理模块（Manager）详细设计（新增）

用户语义拆解：**AI 智能体经理**（Agent 实体化管理）+ **规则联动**（§2.2/2.3 已覆盖，此处收口）+ **管理者驾驶舱**（宿主的一站式指挥面）。

### 3.1 AI 智能体经理（Agent 实体化）

#### 3.1.1 现状与差距

- 现状：`CrmClient.agentName` 仅字符串字段（线索归属 Agent 名称），Agent 无实体、无状态、无配置、无 KPI
- 竞品：AutoManus AI Agent Hub 卡片式管理（名称/状态/知识库/绑定/模型/Deploy，v5 取证）+ Per-agent follow-ups 开关组（v6 取证）
- **边界声明（红线）**：AutoManus 的 Agent 配置分享（Make shareable / invite link / 认领停用原部署 / Restrict to email）= **PLT-2 宿主层（brand-app/能力市场）**，本模块不实现，底座与插件均不落

#### 3.1.2 Agent 实体（新增 CrmAgent）

```typescript
/** AI 智能体实体(经理模块核心模型) */
export interface CrmAgent {
  id: string
  /** 唯一名;与 CrmClient.agentName 按 name 关联(迁移兼容:既有线索零改动) */
  name: string
  /** 部署状态(对齐 AutoManus Draft/Deployed;paused 为自有扩展) */
  status: 'draft' | 'deployed' | 'paused'
  /** 职责描述(Agent 的人设/分工,自由文本) */
  role?: string
  /** 绑定渠道(channel-gateway 渠道名) */
  channels: string[]
  /** 模型引用(仅记录模型名,BYO 密钥不落 store) */
  model?: string
  /** PK-3 per-agent 覆盖(undefined = 继承全局;见 §2.2) */
  settings?: Partial<CrmManagerSettings>
  createdAt: string
  updatedAt: string
}

/** 全局默认策略(宿主配置,ManagerSettings;AutoManus Manager settings 对齐) */
export interface CrmManagerSettings {
  autoSendEveryHours: number      // 扫描周期,默认 6
  staleDays: number               // stale 阈值,默认 14
  maxAttempts: number             // 窗口上限,默认 3
  briefEnabled: boolean           // 每日简报开关,默认 true
  briefHourUtc: number            // 简报时刻 1-23,默认 9(对齐 CRM-3 现状)
  briefChannels: string[]         // 简报投递渠道,默认 ['email']
  alertNegativeSentiment: boolean // 四类警报开关,默认 false
  alertCompetitorMentioned: boolean
  alertDealClosed: boolean        // 成交简报默认 true
  alertProactive: boolean
  insightRefreshDays: number      // 洞察刷新周期,默认 14(§1.2.2)
  visitorRipeInteractions: number // 访客成熟阈值,默认 3(§1.2.3)
  visitorRipeDays: number         // 默认 7
}
```

- 绑定关系：1 Agent : N 线索（`client.agentName === agent.name`）；Agent 删除前置校验：仍有绑定线索时拒绝（或强制 `--reassign`，设计取**拒绝 + 提示改绑**，简单安全）
- 生命周期：draft（草稿，不参与扫描）→ deployed（部署，参与扫描与驾驶舱）→ paused（暂停，`followupsEnabled` 视为 false 但保留 KPI 历史）
- 工具面：`crm_agent_register` / `crm_agent_update` / `crm_agent_remove`（写，经审批）+ `crm_agent_list` / `crm_agent_stats`（读，免审）
- 事件面：`crm.agent.registered` / `crm.agent.updated` / `crm.agent.removed`

#### 3.1.3 Agent KPI 考核（产出度量）

`crm_agent_stats` 读工具 + `agentStats()` 纯函数聚合（不做定时物化，读时聚合，量级友好）：

```typescript
interface CrmAgentStats {
  agentId: string
  name: string
  status: CrmAgent['status']
  /** 绑定线索数 + 温度分布 */
  clients: number
  temperature: { hot: number; cooling: number; waiting: number; warm: number }
  /** 草稿产出:该 Agent 绑定线索上的草稿生成数 + 审批通过率 */
  draftsGenerated: number
  approvalRate: number            // approved / (approved + rejected)
  /** 任务完成率(open vs done,按绑定线索) */
  taskCompletion: number
  /** 成交贡献:绑定线索中已成交 stage 的 value 合计 */
  closedValue: number
  pipelineValue: number           // 非终态 value 合计
  /** 近 7 日互动数(温度时钟佐证) */
  interactions7d: number
}
```

- 数据来源全部为 store 既有数据（clients/followups/tasks/attempts/draft-gate 草稿状态），零新增采集
- 竞品映射：AutoManus Agent 卡片信息（状态/绑定/模型）+ 我们补齐其未明示的 KPI 维度（审批通过率是 PK-1 闸门下的天然独有指标——**审批通过率 = AI 外发质量的可量化考核**，这是竞品没有审批闸门所以无法度量的差异化指标）

#### 3.1.4 规则联动收口（与 §2 的接口）

1. Agent 级开关：`agent.settings.followupsEnabled === false` 或 `status !== 'deployed'` → 该 Agent 绑定线索全部跳过扫描
2. Agent 专属规则：`scope='agent'` 规则只扫该 Agent 线索（§2.3）
3. Alerts 联动：`alertCompetitorMentioned` 等四开关在 Agent 级可覆盖（§2.2 resolveSettings）
4. 简报联动：`briefEnabled` Agent 级关闭 → 该 Agent 线索不进该 Agent 简报段落（每日简报按 Agent 分段输出，见 §3.3.2）

### 3.2 管理者驾驶舱（Manager Cockpit）

宿主的一站式指挥面。**双形态约束**：code 版（CLI）提供只读摘要（`/cockpit` slash 命令），WebUI 版（panel）提供完整交互——对齐 c0-c5 双形态升级既定架构。

#### 3.2.1 驾驶舱五区块

| 区块 | 内容 | 数据源 | 竞品对齐 |
|------|------|--------|---------|
| ① 审批队列 | pending 草稿列表（来源规则/简报/保温/通知全类型）+ 每条可展开预览 + 批准/拒绝/编辑操作 | draft-gate pending 队列 | AutoManus 待审草稿区（含空态文案范式：无待审时明示系统节奏「每 6h 自动扫描」） |
| ② 管道 KPI | pipeline 六阶段分布 + 温度四态分布 + 转化漏斗 + totals | CrmBrief 扩展 | AutoManus Dashboard |
| ③ Agent 排行 | AgentStats 列表（§3.1.3 全字段），按 closedValue/approvalRate 可排序 | agentStats() 聚合 | AutoManus Agent Hub 卡片（超集：补 KPI） |
| ④ 预警中心 | CrmAlert 流（四类事件，kind 过滤 + 未读标记）+ 点击展开关联客户上下文 | crm_alert_list | AutoManus 四类 Alerts |
| ⑤ 设置面板 | ManagerSettings 三件套 + 简报配置（hour UTC + 渠道）+ per-Agent 覆盖矩阵（每 Agent 一行，undefined 列显示「跟随全局」） | crm_settings_* 工具 | AutoManus Manager settings 四区块（Briefs/Follow-ups/Alerts/Per-agent follow-ups 一一对齐） |

#### 3.2.2 端点设计（WebUI 投影扩展）

复用现有 projections 模式（装配后暴露、未装配诚实降级 `enabled:false`）：

```
GET  /api/crm/agents              → Agent 列表 + 绑定线索数
GET  /api/crm/agents/:id/stats    → CrmAgentStats
GET  /api/crm/alerts?kind=&unread=→ 预警流
GET  /api/crm/settings            → ManagerSettings(全局) + 各 Agent 覆盖
PUT  /api/crm/settings            → 更新全局(宿主操作,写审计)
PUT  /api/crm/agents/:id/settings → per-agent 覆盖(undefined=回归全局)
GET  /api/crm/cockpit             → 驾驶舱聚合(五区块一次取齐,面板首屏)
GET  /api/drafts/:id/preview      → PK-5 预览沙盒(渠道真实渲染预览)
POST /api/drafts/:id/approve|reject → 审批操作(已有 PK-1 机制,驾驶舱复用)
```

- SSE 实时推送：`crm.*` + `draft.*` 事件经 dataBus → projections 直达（复用既有通道，零新增机制）
- 降级语义：crm 未装配时全部端点 `enabled:false` 空数组（对齐现有 `/api/crm/stats` 模式）；draft-gate 未装配时审批区块显示「未启用审批闸门」

#### 3.2.3 PK-5 生成物预览沙盒（P1，随 M3）

- 语义：审批者所见即用户所见——草稿按目标渠道渲染（email → 收件箱样式预览；telegram → 气泡样式预览）
- 实现：纯前端渲染层（panel 内组件按 channel 字段选模板），变量已渲染的 subject/body 直接排版，**不做二次网络请求**（红线：预览不投递、不触碰 outbox）
- 变量缺失占位符在预览中以高亮标出（对齐 §2.5 fail open 策略的可见性）

#### 3.2.4 每日简报增强（CRM-3 扩展）

- 简报按 Agent 分段（绑定的线索归入其 Agent 段落；未绑定线索入「未分配」段）
- 新增段落：温度分布快照 + 当日 Alerts 摘要 + Agent KPI 变化（对比前日：closedValue 增量 / 审批通过率变化）
- `briefHourUtc` 变更时：重建定时任务（幂等，对齐 CRM-3 重启不重复建模式）

---

## 四、数据模型与工具面变更汇总（零破坏声明）

### 4.1 新增模型（全部可选进 StoreShape，旧数据文件直接兼容）

`CrmAgent` / `CrmManagerSettings`（缺省值内置，无文件时按默认构造）/ `CrmAlert` / `CrmVisitorView`（聚合视图，不落盘）

### 4.2 扩展字段（全部可选）

| 模型 | 新增字段 | 缺省语义 |
|------|---------|---------|
| `CrmWebsiteInsight` | `signalTags?: CrmInsightSignal[]` | 视为 other |
| `CrmFollowupRule` | `scope?: 'global' \| 'agent'`、`agentId?: string` | global（现状） |
| `CrmBrief` | `temperature` 分布、`agents: CrmAgentBrief[]` 分段 | 空数组（现状等价） |

### 4.3 工具面（23 → 33）

新增 10 工具：写 5（`crm_agent_register` / `crm_agent_update` / `crm_agent_remove` / `crm_settings_update` / `crm_alert_record`，全走审批）+ 读 5（`crm_agent_list` / `crm_agent_stats` / `crm_alert_list` / `crm_settings_get` / `crm_visitor_view`，免审）。

### 4.4 事件面（crm.* topic 新增）

`crm.agent.registered` / `crm.agent.updated` / `crm.agent.removed` / `crm.alert.recorded` / `crm.settings.updated`

---

## 五、AutoManus 竞品映射总表

| AutoManus 实测（v5/v6 取证） | 本设计对应 | 归属 |
|------------------------------|-----------|------|
| Manager settings · Briefs（daily brief + Brief hour UTC + 渠道） | §3.2.2 设置面板 + §3.2.4 简报增强 + `CrmManagerSettings.briefHourUtc/briefChannels` | crm-plugin |
| Manager settings · Follow-ups 三参数（6h / stale N / max attempts） | `CrmManagerSettings.autoSendEveryHours/staleDays/maxAttempts`（§3.1.2）+ resolveSettings（§2.2） | crm-plugin |
| Manager settings · Alerts 四开关 | `CrmAlertKind` 四类 + 四开关（§2.4/§3.1.2） | crm-plugin |
| Per-agent follow-ups（每 Agent 独立开关组） | `CrmAgent.settings` 覆盖 + 一键回归（undefined）（§2.2/§3.1.2） | crm-plugin |
| 配置继承模型（全局→覆盖→Follow general again，三处同构） | 三层 resolveSettings 纯函数（§2.2） | crm-plugin |
| 四状态规则引擎 × 模板 × 跟进队列 | PK-2 已落地（§2.1），本设计扩 scope + 变量字典 | crm-plugin |
| Proactive BMA pings | 洞察刷新调度 everyDays（§1.2.2） | crm-plugin |
| 访客资产化（匿名→成熟→升级） | PK-6 visitorView 成熟度（§1.2.3） | crm-plugin |
| Agent Hub 卡片（名称/状态/绑定/模型/Deploy） | CrmAgent 实体 + status 生命周期（§3.1.2） | crm-plugin |
| Agent 配置分享 + 邀请链接认领 + 认领停用原部署 + restrict email | **不落**——PLT-2 宿主层（brand-app/能力市场） | 宿主层（边界声明） |
| CSV 导入无清洗层（竞品弱点） | CRM-2 导入清洗层 preview/commit 两段式（§1.2.4） | crm-plugin |
| 审批闸门（待审→确认→发送） | PK-1 已落地（179 基线），驾驶舱①复用（§3.2.1） | 底座（已有） |
| 任务认领（team_items.assignee/claims） | PK-8 已落地（协作字段 + task.claimed 事件） | 底座（已有） |
| 审计 hash 链（team_events.prev_hash） | 已有 approval-audit；hash 链补强另列（不属本设计范围） | 底座（已有） |

**差异化超集**（竞品没有的）：审批通过率 KPI（PK-1 闸门独有度量）、洞察→产品连接→保温三段链（matchOffers）、Agent 专属规则（scope）、双形态（CLI + WebUI）。

---

## 六、红线校验清单

1. **纯底座红线**：情绪判定/竞品识别等 AI 语义判断不进插件——Alerts 事件由 Agent 会话产出（`crm_alert_record` 经审批存证），插件只做路由；洞察信号标签由 AI 会话打标。通过。
2. **PK-1 审批红线**：Alerts 通知草稿、跟进草稿、简报、保温首触、产品更新通知——**一律 pending**，人工审批后 outbox 投递；AI 不获审批权；驾驶舱批准/拒绝操作仅宿主可用。通过。
3. **265 基线不回退**：全部模型变更可选字段/可选集合；工具面只增不改（23 → 33）；事件只增；扫描器过滤对无 Agent 数据（现状）语义不变（scope 缺省 global、无 agentName 线索走全局规则）。通过。
4. **零注册红线**：ManagerSettings 无文件按默认构造，不写盘直到首次显式更新；CrmAgent 注册才生效。通过。
5. **PLT-2 边界**：Agent 配置分享/认领停用/invite link 不落本设计，归宿主层。通过。
6. **数据安全**：`CrmAgent.model` 仅记录模型名，BYO 密钥不落 store。通过。

---

## 七、测试计划（265 → 目标基线）

| 批次 | 测试项（新增，只增不改） | 预估项数 |
|------|------------------------|---------|
| M1 | Agent CRUD/绑定关系/删除守卫（有线索拒绝）/status 生命周期/事件发布/持久化恢复 | +8 |
| M2 | resolveSettings 三层继承纯函数（含一键回归）/规则 scope 过滤/Alerts 四类存证+开关路由/deal_closed 自动事件/变量字典扩展渲染含缺失占位 | +10 |
| M3 | 驾驶舱端点（装配/降级/cockpit 聚合/Agent stats 正确性/审批通过率计算）/PK-5 预览渲染（email/telegram 两模板）/简报分段+hour 变更重建幂等 | +10 |
| M4 | visitorView 成熟度三态/升级建议/洞察刷新调度幂等/signalTags 联动重跑 matchOffers/导入 preview-commit 两段式 | +8 |
| **合计** | selftest-crm 29 → 65 附近，全量 265 → **约 291**（以实现为准，文档目标区间 285-295） | |

对标验证（发布前硬性环节，对齐 AutoManus）：扫描器全链路（策略参数→任务节奏）/四触发数据映射/防骚扰窗口/简报 hour UTC/per-agent 覆盖开关/审批队列空态文案——六项并入 M2/M3 测试。

---

## 八、开放问题（评审时定夺）

1. `crm_settings_update` 是否对 AI 开放写（走审批）还是仅宿主 CLI/UI 可写？本设计取「工具面开放 + 审批闸门 + 建议宿主专用」（与现有写工具一致），若评审认为策略配置属宿主特权，可从 writeTools 移除。
2. Agent 排行的 approvalRate 分母是否含 expired 草稿？本设计取 approved/(approved+rejected)，expired 不计。
3. 洞察刷新调度是否需要 per-client 覆盖（个别高价值客户更密探测）？本设计仅全局 + per-agent 两层，per-client 留待需求实证后加。
4. CRM-2 导入清洗是否支持 Excel（xlsx）还是先 CSV？建议先 CSV（对齐竞品能力基线即可），xlsx 随 adventure-platform 数据下达批次走。

---

## 九、评审与落码流程

1. 本文档评审（用户确认三模块语义与开放问题四项）
2. 按 M1 → M2 → M3 → M4 里程碑落码，每里程碑：实现 + selftest 新增 + 全量基线验证 + 提交推送
3. 全部完成后跑对标验证六项（§七），通过后方可宣发（产品化流程硬性环节）
