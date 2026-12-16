# CRM AUTO 模块详细设计 v1 —— 定时部署 / 分享认领

- 设计日期：2026-11-14
- 状态：**设计文档先行，评审后落码**（沿用 2026-10-20 拍板流程）
- 需求来源（用户原话）：「写个 CRM AUTO」「对标 automanus」；既有对标结论：「对比 AutoManus 发现任务模块缺少自动定时能力，需补充基于业务洞察的定时部署、其他用户认领分享的模式」
- 竞品基线：AutoManus 调研报告 v8（2026-10-25，全模块遍历）+ v6/v7 治理层证据
- 现状基线：crm-plugin 三模块（洞察/规则/经理 M1-M4）已落地；底座 task-queue 已支持 schedule（once/cron）+ PK-8 认领；e2e 与全量测试以仓内当前基线为准
- 载体：全部落在 `crm-plugin`（新增 `auto.ts` + `durable.ts`/`store.ts` 扩展），符合纯底座红线

---

## 〇、模块定位与总览

### 0.1 AUTO 是什么

AUTO = 洞察/规则/经理三模块之上的**编排层**：把业务信号（跟进规则、温度、洞察、简报、保温计划）一键部署为**定时任务**，把部署好的自动化变成**可分享、可认领的资产**。

AutoManus 对应物（v8 实证）：Manager settings 的「Auto-send follow-ups every 6 hours / Generate daily brief / Brief hour UTC」= **宿主配置的业务策略**而非逐条 cron；AUTO 模块把这一语义产品化为**策略实体（CrmAutoPolicy）**——策略可部署、可暂停、可分享、可认领，节奏与阈值全部参数化并继承 PK-3 配置模型。

### 0.2 三层拓扑与数据流向

```
┌────────────────────────────────────────────────────────────────┐
│ 信号层(已有): 跟进规则四触发 | 温度四态 | 洞察信号标签 | 简报 | 保温计划 │
└──────────────┬─────────────────────────────────────────────────┘
               ▼
┌────────────────────────────────────────────────────────────────┐
│ 策略层(本设计新增): CrmAutoPolicy                                │
│   source(kind) × cron 节奏 × scope(global/agent) × 生命周期       │
│   draft → deployed ⇄ paused;分享 sharedTo;认领 claims           │
└──────────────┬─────────────────────────────────────────────────┘
               ▼ 部署(幂等)                ▲ 认领(派生接管)
┌────────────────────────────────────────────────────────────────┐
│ 执行层(已有): task-queue cron 任务([auto_scan:<kind>] 标记委派)    │
│   → 宿主 executor → Agent 会话/生成器 → draft-gate pending(PK-1)  │
└────────────────────────────────────────────────────────────────┘
```

### 0.3 AutoManus 对标映射表

| AutoManus 实证（v8 出处） | AUTO 模块对应设计 | 章节 |
|---|---|---|
| Auto-send follow-ups every 6 hours（Manager settings §八） | `followup_scan` 内置策略，cron 缺省 `0 */6 * * *` | §2.2/§3 |
| Generate daily brief + Brief hour UTC 9（§八） | `brief_daily` 内置策略，cron 由 `briefHourUtc` 派生，变更时幂等重建 | §3.3 |
| Proactive BMA pings 主动探测（§八 Alerts） | `insight_refresh` 策略（标记委派洞察刷新，不做底座网络抓取，红线同 v1 §1.2.2） | §2.2 |
| Per-agent follow-ups 覆盖（每 Agent 独立开关，§八） | policy `scope=agent` + PK-3 `resolveSettings` 继承链复用 | §2.3 |
| 空态明示系统节奏「每 6h 自动扫描」（§7 审批队列范式） | 运行台账 + `nextRunAt` 投影，空态明示下次扫描时刻 | §5 |
| Agent 分享/认领停用原部署（v8 §二；v1 已划 PLT-2 边界） | CRM 层**内聚等价**：规则/策略分享 → 认领 → 派生接管 + 原策略自动 paused（不含 invite link/restrict email，见 §8 红线） | §4 |
| 前置门禁「You need an AI agent before…」（§七 Ads） | 吸收点 #22：scope=agent 策略要求目标 Agent 存在且 deployed 才执行 | §2.3 |
| API Keys 点名 Cursor/Claude Code（§八 API Access） | AUTO 工具面全部走既有工具协议（读免审/写审批），外部 AI 工具零改造可调用 | §6 |

---

## 一、现状盘点（已落地 / 缺口）

### 1.1 已落地（AUTO 复用，不重复造）

| 能力 | 实现位置 | AUTO 复用方式 |
|---|---|---|
| 定时任务（once/cron + catchup + 隔离） | `durable/task-queue.ts` | 策略部署 = 建 cron 任务；`nextCronTime` 提供 nextRunAt 投影 |
| 协作认领（PK-8：assignee/claimState/claimCriteria/createdBy） | `task-queue.ts` | 分享认领的底层语义参照；CRM 层另有自己的策略认领台账 |
| 跟进规则扫描器（PK-2 四触发 + 三道防骚扰闸） | `crm-plugin/durable.ts createFollowupScanner` | `followup_scan` 策略驱动的目标生成器，逻辑零改动 |
| 每日简报生成器（CRM-3，同日去重） | `durable.ts createBriefGenerator` | `brief_daily` 策略驱动的目标生成器，逻辑零改动 |
| 配置继承（PK-3 全局默认 ← per-agent 覆盖） | `store.ts resolveSettings` | 策略阈值/开关继承同模型 |
| Agent 生命周期（draft→deployed⇄paused + 前置门禁） | `store.ts CrmAgent` | 策略生命周期同构；deployed 门禁复用 |
| 洞察刷新调度设计（v1 §1.2.2，`[insight_refresh:<clientId>]` 标记） | 设计已定，待落码 | 归入 AUTO 的 `insight_refresh` 策略形态统一落地 |

### 1.2 缺口（本设计补齐）

1. **节奏硬编码**：`crm-daily`（plugin.ts ctx.scheduler）与 CRM-3 简报任务的 cron 写死在代码/装配层，用户与 AI 均无法查看、调整、暂停——AutoManus 把这些做成 Manager settings，我们做成策略实体。
2. **无策略实体**：自动化不可枚举、不可暂停、不可审计（AutoManus v7 空态范式「每 6h 自动扫描」在面板无对应投影）。
3. **无分享认领**：规则/策略不可分享给其他 Agent 认领，无法实现「其他用户认领分享的模式」。
4. **无运行台账**：扫描器每次触发产出多少候选/草稿，无留痕，无法回答「自动化在干什么、干得怎样」。

---

## 二、数据模型（store.ts 扩展）

### 2.1 策略实体

```typescript
/** AUTO 策略源(五类;缺省节奏见 DEFAULT_AUTO_POLICIES) */
export type CrmAutoSource =
  | 'followup_scan'     // 跟进规则周期扫描(驱动 createFollowupScanner,对标 6h auto-send)
  | 'brief_daily'       // 每日简报(驱动 createBriefGenerator,briefHourUtc 派生 cron)
  | 'insight_refresh'   // 洞察刷新(标记委派 [insight_refresh:<clientId>],每 N 天)
  | 'temperature_scan'  // 温度联动(对 cooling/waiting 客户按节奏生成保温动作候选)
  | 'nurture_run'       // 保温计划日巡检(D0/D+3/D+7 任务链到期执行标记委派)

/** 策略生命周期(与 CrmAgent 同构):draft 不参与调度;deployed 在役;paused 保留台账 */
export type CrmAutoPolicyStatus = 'draft' | 'deployed' | 'paused'

/** 单次运行台账(环形保留,默认 20 条) */
export interface CrmAutoRun {
  at: string                       // 触发时刻(ISO)
  triggeredBy: 'cron' | 'manual' | 'catchup'
  candidates: number               // 本轮命中候选数(扫描器返回种子数)
  draftsQueued: number             // 实际入队草稿数(去重/静默窗/上限过滤后)
  note?: string                    // 异常/降级备注(如 gate 缺省只建任务链)
}

export interface CrmAutoPolicy {
  id: string
  name: string
  source: CrmAutoSource
  /** 5 字段 cron;缺省按 source 取内置值;brief_daily 缺省由 briefHourUtc 派生 */
  cron?: string
  /** 作用域:global 全部线索(缺省)/ agent 限单智能体名下(吸收点 #22 前置门禁) */
  scope: 'global' | 'agent'
  /** scope=agent 必填:目标智能体 ID(存在性校验;deployed 才执行) */
  agentId?: string
  status: CrmAutoPolicyStatus
  /** 部署锚点:task-queue 任务 ID(幂等重建/暂停恢复/认领停用的句柄) */
  taskId?: string
  /** 分享:允许认领的智能体 ID 清单 */
  sharedTo: string[]
  /** 认领台账:谁在何时认领、派生策略 ID(审计留痕) */
  claims: Array<{ byAgentId: string; policyId: string; at: string }>
  /** 派生溯源:本策略由哪个父策略认领产生(认领实例携带) */
  derivedFrom?: string
  runs: CrmAutoRun[]
  createdAt: string
  updatedAt: string
}
```

### 2.2 内置缺省策略（bootstrap 模板）

对标 AutoManus「有 Manager settings = 有部署」的开箱语义，缺省值全部来自 `DEFAULT_MANAGER_SETTINGS`（零硬编码业务值）：

```typescript
export const DEFAULT_AUTO_POLICIES: ReadonlyArray<
  Pick<CrmAutoPolicy, 'name' | 'source' | 'scope'> & { cronFromSettings?: 'briefHourUtc' | 'insightRefreshDays' }
> = Object.freeze([
  { name: '跟进扫描·每6小时', source: 'followup_scan', scope: 'global' },   // cron 缺省 '0 */6 * * *'
  { name: '每日简报', source: 'brief_daily', scope: 'global', cronFromSettings: 'briefHourUtc' },
  { name: '洞察刷新·周期', source: 'insight_refresh', scope: 'global', cronFromSettings: 'insightRefreshDays' },
])
```

- `crm_auto_bootstrap`（写，审批）：一键把三条内置策略建为 draft 并部署；已存在同 `source+scope+agentId` 的策略时跳过（幂等）。
- `brief_daily` 的 cron 派生：`0 ${briefHourUtc} * * *`；`insight_refresh` 的节奏从 `insightRefreshDays` 换算为每日低峰整点扫描、任务内按天数门槛过滤（与 v1 §1.2.2 标记委派一致），cron 本身保持每日一跳。

### 2.3 校验与解析（纯函数，对齐既有风格）

| 函数 | 语义 | 竞品对齐点 |
|---|---|---|
| `validateAutoPolicy(p)` | cron 5 字段格式校验（`*/6`/区间/列表语法，复用 task-queue `parseCron` 语义；宿主侧以「366 天内无匹配=非法」兜底，对齐 task-queue 隔离语义）；scope=agent 时 agentId 必填且 Agent 存在；status 合法性 + 迁移守卫（同 CrmAgent：draft→deployed，deployed⇄paused，不可回退 draft） | 吸收点 #22 前置门禁 |
| `resolveAutoPolicy(policy, agent, settings)` | 生效视图：`{ cron, enabled }`——cron 缺省回填；enabled = status==='deployed' && (scope=global \|\| agent.status==='deployed')；阈值字段经 `resolveSettings` 继承 | Per-agent follow-ups 覆盖链（§八） |
| `nextRunAt(policy, now)` | 经 task-queue `nextCronTime` 投影下次触发时刻；paused/draft 返回 undefined | 空态明示系统节奏范式（§7） |

**零破坏红线**：StoreShape 新增 `autoPolicies?: CrmAutoPolicy[]` 可选字段；旧数据无此字段 = 无策略 = 行为与现状完全一致（CRM-3 简报任务照常运行）。

---

## 三、定时部署（Deploy）详细设计

### 3.1 部署执行器（durable.ts 扩展）

策略部署 = 在 task-queue 建/绑定一条 cron 任务，instructions 携带标记委派（复用 CRM-3 已验证模式）：

```
[auto_scan:<source>]  → 宿主 executor 按标记路由到对应生成器/委派逻辑
```

| 步骤 | 动作 | 幂等保障 |
|---|---|---|
| deploy | 建 task-queue 任务：`title=CRM AUTO·<name>`，`schedule={kind:'cron',cron}`，instructions 含 `[auto_scan:<source>]` + `[auto_policy:<policyId>]`，`createdBy='crm-auto'` | 先按 `[auto_policy:<policyId>]` 查既有任务，命中即复用绑定（不新建）；`brief_daily` 特例：若已存在 CRM-3 简报任务（`[draft_scan:crm.brief]` 标记）则直接绑定其 taskId |
| pause | 策略转 paused + task-queue 任务取消（不删除台账） | 对 paused 重复 pause 幂等 |
| resume | 策略转 deployed + 按 `nextCronTime` 重排；**catchup 不补跑 paused 期间的错失轮次**（paused 语义 = 静默，非积压） | catchup 语义与 task-queue 既有行为对齐说明落注释 |
| settings 联动 | `briefHourUtc` 变更时重建 `brief_daily` 的 cron 任务（对齐 v1 §3.4-4「变更时重建，幂等，重启不重复建」） | 同 marker 查旧换新 |

### 3.2 运行留痕（扫描器注入点）

`createFollowupScanner` / `createBriefGenerator` 等生成器执行处，由 executor 把 `{at, triggeredBy, candidates, draftsQueued, note}` 追加到策略 `runs`（环形 20 条）并发布 `crm.auto.run` 事件。生成器逻辑零改动，留痕在 executor 层包裹。

### 3.3 温度联动与保温巡检（新信号源接入）

- `temperature_scan`：扫描 `temperatureStats` 中 cooling/waiting 客户，产出保温动作候选草稿（复用 PK-2 静默窗/上限三道闸防骚扰）——对标 AutoManus「温度是行动触发器」的自动化闭环。
- `nurture_run`：日巡检 `plans` 中 active 保温计划，到期步骤产出标记委派任务（`[nurture_step:<planId>:<stepIndex>]`），首触草稿仍走既有 `crm_nurture_generate` → PK-1 链路。

---

## 四、分享认领（Share & Claim）详细设计

### 4.1 语义定义（CRM 层内聚等价，非宿主 invite link）

| 动作 | 语义 | AutoManus 对标 |
|---|---|---|
| share | 策略 `sharedTo` 增加目标 Agent ID（目标须 deployed）；分享不改变原策略运行 | Make shareable |
| claim | 认领者须在 `sharedTo` 内且 Agent deployed；认领 = **生成派生策略**（`derivedFrom=父ID`，`scope='agent'`，`agentId=认领者`，继承 source/cron）+ 父策略 `claims` 留账 + **父策略自动转 paused（认领停用原部署）** + 派生策略 deployed | 认领停用原部署 |
| unclaim | 删除派生策略；若其 derivedFrom 父策略 paused 且无其他在役派生实例 → 父策略恢复 deployed | —（管理兜底动作） |

### 4.2 防重复扫描（家族 dedupe）

派生策略生效后，父策略 paused 天然消除双跑；补偿路径（unclaim 恢复）期间的同轮重复，由执行层 dedupe key 扩展吸收：`<source>|<familyRootId>|<clientId>`（familyRoot = derivedFrom 链根），同一轮同一客户同源只出一份候选。

### 4.3 边界（沿用 v1 §「PLT-2 边界」声明并收窄）

v1 已声明 AutoManus 的 **Agent 配置分享**（invite link / 认领停用原部署 / Restrict to email）归宿主层。本设计**不做 invite link、不做 restrict email、不做跨租户分享**；只做 CRM 库内策略的 `sharedTo` 显式授权 + 认领台账。认领停用原部署的语义在 CRM 策略层内聚实现（4.1），不触碰宿主 Agent 部署。

---

## 五、运行台账与面板

### 5.1 台账投影（读免审）

- `crm_auto_policy_get`：策略 + `nextRunAt` + 最近 runs + claims 台账。
- `crm_auto_runs_list`：全策略 runs 按时间倒序聚合（分页参数 from/limit）。

### 5.2 面板（panel-next AutomationPage 扩展 CRM AUTO 分区）

| 区块 | 内容 | 对标范式 |
|---|---|---|
| 策略列表 | 名称/来源/节奏/作用域/状态徽章/下次运行 | Agent 卡片状态机（v8 §三） |
| 运行台账 | 每轮候选数/入队数/触发方式 | 空态明示节奏：「每 6h 自动扫描」→「下次扫描 <nextRunAt>」 |
| 分享认领 | 分享目标选择、认领记录、认领/交还按钮 | 认领停用原部署 |

写操作（部署/暂停/分享/认领）在面板走既有审批通道，AI 侧同权（PK-1 红线对人与 AI 一致）。

---

## 六、工具面清单（durable.ts 注册）

| 工具 | 类型 | 说明 |
|---|---|---|
| `crm_auto_policy_list` | 读 | 过滤 source/status/scope；附 nextRunAt |
| `crm_auto_policy_get` | 读 | 详情 + runs + claims |
| `crm_auto_runs_list` | 读 | 聚合台账 |
| `crm_auto_policy_deploy` | 写（审批） | 新建并部署策略（source/cron/scope/agentId；幂等） |
| `crm_auto_policy_pause` | 写（审批） | 暂停（任务取消，台账保留） |
| `crm_auto_policy_resume` | 写（审批） | 恢复（重排下次触发） |
| `crm_auto_policy_remove` | 写（审批） | 删除（deployed 态拒绝，先暂停） |
| `crm_auto_policy_share` | 写（审批） | sharedTo 增删 |
| `crm_auto_policy_claim` | 写（审批） | 认领 → 派生接管 + 父 paused |
| `crm_auto_policy_unclaim` | 写（审批） | 交还 → 删派生 + 父恢复 |
| `crm_auto_bootstrap` | 写（审批） | 一键生成三条内置策略并部署（幂等） |

全部追加进 `writeTools` 写名单（读工具不进名单，维持免审语义）。

---

## 七、里程碑（工程实施序）

| 里程碑 | 内容 | 依赖 | 验收 |
|---|---|---|---|
| A1 | 策略实体 + store CRUD + `validateAutoPolicy`/`resolveAutoPolicy` 纯函数 + 零破坏迁移 | 无 | 单测：校验矩阵/继承链/旧数据加载 |
| A2 | 部署执行器（deploy/pause/resume 幂等 + `[auto_scan]` 标记委派 + runs 台账 + settings 联动重建） | A1 | 单测：幂等部署/paused 不补跑/briefHourUtc 重建 |
| A3 | 分享认领（shareTo/claims/派生实例/认领停用原部署/家族 dedupe/unclaim 恢复） | A2 | 单测：认领接管/交还恢复/dedupe |
| A4 | bootstrap + 工具面 + 面板分区 + e2e 对标 | A3 | e2e：部署→触发→草稿 pending 全链路 |

---

## 八、边界声明与红线

1. **PK-1 红线**：AUTO 只产 pending 草稿/标记委派任务；approve/reject/deliver 仅宿主/UI；全部写工具入审批名单。
2. **PLT-2 边界（收窄重申）**：invite link、Restrict to email、跨租户 Agent 配置分享不落；只做库内 `sharedTo` 显式授权。
3. **零破坏**：`autoPolicies` 可选字段；无策略 = 现状行为；CRM-3 简报任务兼容绑定不新建。
4. **cron 有效性**：366 天无匹配 = 非法（对齐 task-queue 隔离语义）；paused 不参与 catchup 补跑。
5. **业务值不进底座**：6h/7d/3 次/60 天等数值全部取自 ManagerSettings/策略参数；底座与插件不含任何行业语义。
6. **不做底座网络抓取**：`insight_refresh` 仍为标记委派，洞察由宿主 Agent 会话产出（红线同 v1 §1.2.2）。

---

## 九、测试对标清单（延续 v8 §十一编号链，新增 #6）

1. **#6-AUTO 全局治理对标**：6h 周期扫描缺省值 × per-agent 覆盖链（share→claim 后认领者名下独立节奏）vs AutoManus Manager settings 四参数组。
2. **AUTO-1 幂等部署**：重复 deploy 同策略不重复建任务；brief_daily 与既有 CRM-3 任务绑定不新建。
3. **AUTO-2 暂停语义**：paused 期间 cron 到期不执行、catchup 不补跑；resume 后下次触发正确。
4. **AUTO-3 认领闭环**：share→claim→派生 deployed + 父 paused；unclaim→父恢复；全程 claims 台账留痕。
5. **AUTO-4 台账诚实**：runs 记录 candidates/draftsQueued 与实际入队数一致（含静默窗/上限过滤场景）。
6. **AUTO-5 零破坏**：无 autoPolicies 的旧 store.json 加载后行为与升级前一致；CRM-3 简报链路回归。

---

## 十、评审检查单

- [ ] 策略生命周期与 CrmAgent 同构（draft→deployed⇄paused）是否确认？
- [ ] 认领停用原部署（父策略自动 paused）语义是否确认？（AutoManus 对标项）
- [ ] `temperature_scan` / `nurture_run` 两类新信号源是否纳入 A3/A4 范围，或首版收敛为三类（followup/brief/insight）？
- [ ] 家族 dedupe key（`<source>|<familyRootId>|<clientId>`）是否认可？
- [ ] 面板分区归属 AutomationPage 还是 CRM 驾驶舱（cockpit）？
- [ ] PLT-2 边界收窄表述（§4.3）是否确认？
