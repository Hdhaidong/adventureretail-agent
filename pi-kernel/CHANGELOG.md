## 3.2.0(2026-12-16):运营取代 Phase 1+2——Amazon SP-API + Walmart Marketplace API 直连

- Amazon SP-API 连接器:六操作(查/改价格·查/改库存·订单·Listing)+ LWA 认证(自动刷新缓存)+ 审批升级协议(写操作)
- Walmart Marketplace API 连接器:六操作 + Basic auth token(15min 缓存)+ 同款审批治理
- 内核接线:env 工厂诚实降级(凭据缺任一 = 不装配,投影如实列缺失)+ 状态端点 /api/amazon-spapi · /api/walmart-api
- 决策审查系统(对标 OpenWorker decision_reviewer 三件套):afterTool 自动捕获 + 零 LLM 事实提取 + 注入式 reviewer
- 自动更新通道:latest.json 发布源生成器 + 启动器检查(OpenWorker 模式)
- 面板:任务管理正名(队列主表+行内执行/取消)+ 消息频道专属页 + 活对话(POST /api/chat)
- 自测:Amazon 18/18 · Walmart 19/19 · 全链 79/79 绿
# Changelog

## v2.6.0 — 2026-12-16

**竞品对齐批次Ⅱ:供应商 env-key 自动发现 + Codemode + Compaction 更正**

### ① 多供应商 env-key 自动发现(对齐 pi ai env-api-keys 语义,矩阵 #6 闭环)

- **`kernel/core/provider-discovery.ts`**:11 家注册表(OpenAI/Anthropic/Google/Azure/Bedrock/OpenRouter/Mistral/Groq/Cerebras/xAI/DeepSeek)——`discoverEnvProviders(env)` 扫描命中('any' 单 key/'all' 双 key 两模式,如 AWS 双 key)+ notConfigured 诚实列缺;`providerCatalog()` 快照
- REPL 新增 **`/providers`**(已发现供应商清单);发现 ≠ 连接(BYO 创建仍由宿主)

### ② Codemode(对齐 pi 内置 Codemode 语义,矩阵 #1 Codemode 残项闭环)

- **`kernel/core/codemode.ts`**:`CodemodeRunner.run(code)` —— agent 写 JS 组合工具调用:
  - **独立 node 子进程**执行用户代码(node:vm 包一层);工具调用经 **JSONL 桥回宿主咽喉点**(executeTool = 审批+审计同一咽喉,治理不旁路)
  - 超时强杀 + timedOut 如实上报;EPIPE 防护;transport 可注入(自测用内存 FakeChild 全协议覆盖,无 OS 管道依赖)
  - 沙箱边界诚实标注:独立进程+审批闸≠安全边界;强隔离走 containerization.md 容器化同一部署

### ③ Compaction 更正(矩阵 #5 🟡→🟢)

- 实证 **compaction.ts(857 行)定制早已具备**:SpanSummarizer 注入式摘要器(不同模型/主题级/代码感知均可经注入实现)+ thresholdPct/capTokens/keepRecentFraction + trim 兜底 + 机械提取(零 LLM)+ 事件持久化/重启回读;cli-app 装配层全参数暴露——此前矩阵判断基于过期 grep,更正

### 验证

- **工具面 + 面板接线**:`defineCodemodeTool`(code_mode 写操作,审批升级协议,经 pi-durable 嵌套调用设计 api.executeTool——治理内联);kernel-native/cli-app 装配(门=approval.gate);**投影 `GET /api/providers`(env 发现+当前模型)/ `POST /api/model`(热切换,host/UI 写)**;面板模型设置页新增「00 · 当前模型与供应商发现」区块(发现表+切换控件)
- `npm test` **77 套件全绿,EXIT 0**(v2.5.2 的 75 + selftest-provider-discovery / codemode);`npm run typecheck` **0 错误**
- 上游对齐矩阵更新:12 维 **9 🟢 / 2 超越 / 1 ⚪ 声明不做**——零红项、零黄项(唯一尾项=schema 迁移绑定)

## v2.5.2 — 2026-12-16

**真实渠道 webhook 入站端点(渠道全链最后一米)+ 面板真实渠道状态表**

- **webhook 端点三连**(projections):`POST /webhooks/slack`(URL 验证握手 + v0 验签 + 编排)· `GET /webhooks/whatsapp`(Meta hub.verify_token 握手)· `POST /webhooks/whatsapp`(x-hub-signature-256 验签 + 编排)
- **`createChannelWebhookHandler`**(channel-inbound):HTTP 语义在内核定(status/body),验签/归一纯函数可注入,默认回退 channel-providers 实现;密钥未配置 = 501 诚实;验签不过 = 401;Slack bot 消息/WhatsApp status 回执 200 跳过
- **cli-app 装配**:router(handler) + taskQueue 编排(autoTask 经 `AR_CHANNEL_AUTOTASK=1` opt-in)+ 密钥经 env(SLACK_SIGNING_SECRET / WHATSAPP_APP_SECRET / WHATSAPP_VERIFY_TOKEN)
- **面板邮件页**:新增「真实渠道供应商」状态表(三渠道配置状态 + 提示,channels-real 投影)
- **完整入站链就绪**:Meta/Slack 后台配 webhook URL → 端点验签 → 归一 → 收件箱(+opt-in 任务)→ agent 处理 → 外发过审批
- **验证**:selftest-channel-webhooks 10 断言 + 全量 74 套件 + typecheck 0;构建经提权(esbuild 沙箱边界)

## v2.5.1 — 2026-12-16

**面板后端对齐:新能力投影四端点 + CRM 业务路由清账(零业务红线第二处残留清除)**

- **CRM 清账**:`projections.ts` 移除 `/api/crm/*` 降级路由组(12 条头注 + 降级块)——品牌剥离漏网的面板后端业务面,回归测试锁定(路由应 404)
- **新能力投影**(面板可见 v2.3-v2.5 内核能力):
  - `GET /api/credentials` — 凭据脱敏清单(零密文)
  - `GET /api/documents` / `GET /api/documents/:id` — 文档清单/全文(404 语义)
  - `GET /api/artifacts` / `GET /api/artifacts/:id` — 产物台账/读回(截断标注)
  - `GET /api/channels-real` — 真实渠道 provider 状态(WhatsApp/Telegram/Slack 三渠道,channels-native 口径)
- **cli-app 装配**:四服务接入(native 服务结构化类型直配,零适配层)+ 扩展注册(先装后跑红线:注册先于任何 submit)+ channelsReal 挂 `approval.gate`(渠道外发过同一审批闸)
- 面板会话同时获得新工具面(credentials_list / documents_* / artifacts_* / channels_*)
- **面板前端三页**(panel v1.2):凭据(脱敏清单)/ 文档(清单+全文读回)/ 产物(台账+sha256+读回截断标注)——WORKSPACE_NAV 扩展(6 项)+ /workspace/ar/* 三路由 + VIEW_META;`npm run build` 通过(tsc -b + vite,55 模块,dist 已刷新)
- **验证**:selftest-panel-projections 7 断言 + 全量 74 套件全绿 + typecheck 0

## v2.5.0 — 2026-12-16

**树形会话 ADR(矩阵 🔴 清零)+ 入站消息→网关→任务编排管线**

### ① ADR 0005:树形会话声明不做(上游对齐矩阵 #3 关闭)

- `docs/adr/0005-tree-sessions-decline.md`:不吸收上游 /tree——树形分支破坏 durable 会话 append-only 审计语义;分叉探索由 control new_session + experience 召回 + documents 修订历史覆盖
- 对齐矩阵 #3 🔴 → ⚪「声明不做」;**12 维矩阵再无未对齐红项**(8 绿/2 超越/1 声明不做/1 部分对齐)

### ② 入站编排管线(渠道故事闭环,审计差距 #3 完全关闭)

- **`durable/channel-inbound.ts`**:`createChannelInboundRouter` — 验签归一消息 → **网关收件箱**(message.received 落 messages.jsonl)→ **opt-in 任务编排**(autoTask,标题=正文截断,instructions 带 `[channel:id]` 来源标记,对齐既有 /task 频道语义)
- 幂等:msg.id 进程内去重(重放零副作用);半自动红线:入箱自动、建任务 opt-in、外发仍必经审批/人工
- v2.3.0 遗留项「入站→网关任务编排接线」就此落地;webhook-gateway 调 verify* 后接 router 即成完整入站链

### 验证

- `npm test` **73 套件全绿,EXIT 0**(v2.4.0 的 72 + selftest-channel-inbound);`npm run typecheck` **0 错误**

## v2.4.0 — 2026-12-16

**竞品对齐批次Ⅰ:bash 沙箱强制 + /model 热切换 + MCP resources/prompts**

### ① bash 强制经 SandboxProvider(对齐 Codex OS 级隔离威胁模型,差距 #2)

- `kernel-native` 装配选项补 `codingTools.sandbox`('local' 透传 / 'docker' 容器隔离 / 自定义实例)——docker 供应商 v2.2.0 已有,此前装配层配不进去
- 探针实证:bash 执行必经 `provider.run`(cwd=工作区锚点),无旁路;审批升级协议(首拒→原样重试)对沙箱路径一致生效
- 说明:Windows 无 Seatbelt/Landlock 等价 syscall 面;本版对齐方式 = **容器级隔离接入点**(docker provider)+ 本机透传可替换——syscall 级强制仍列为长期项

### ② /model 会话热切换(对齐上游 pi 残项 #7)

- 控制协议新增 **`set_model`** 方法(ControlRpc 校验 + `onSetModel` 回调);kernel-native 接 `root.configure({ model })`(下一回合生效,失败不炸协议帧)
- `control-native` 服务面新增 `setModel()`;REPL 新增 **`/model [id]`**(查看/热切换)

### ③ MCP resources/prompts(对齐 Claude Desktop MCP 语义基准)

- `McpClient` 补四方法:`listResources` / `readResource` / `listPrompts` / `getPrompt`(resources/list·read,prompts/list·get)
- in-memory 传输同步支持(可选 handlers;server 无能力时**诚实报错**不伪装空列表)
- 自测含注册表聚合回归(工具面不受影响)

### 验证

- `npm test` **71 套件全绿,EXIT 0**(v2.3.0 的 69 + selftest-model-switch / coding-sandbox / mcp-resources);`npm run typecheck` **0 错误**
- 沙箱跳过项口径同前(提权实测闭环,见 v2.2.0)

## v2.3.0 — 2026-12-16

**原生 agent 零业务化 + print/JSON 单发模式 + 真实渠道适配器(Slack/WhatsApp 入站验签)**

### ① 原生 agent 零业务化(host 红线指令)

- **`host/native-agents.ts`**:中性内置角色 `assistant`(零业务提示词),原生入口(print/control/REPL)全部换装
- **20 电商角色迁出标准仓**:`host/standard-agents.ts` + `evals/cases.ts`(20 角色行为契约)+ `test/selftest-standard-agents.ts` → 业务仓 **adventure-retail-skills**(commit 163e9d4,437 行);pi-kernel 引用清零(grep 实证)
- **evals 零业务化**:`evals/fixture-cases.ts` 中性双角色夹具承载 run.ts 机制验证;selftest-evals 断言改夹具口径(2 夹具 + 1 治理守卫)
- **print/JSON 单发模式**(上游对齐矩阵 #2 残项,对齐 `pi -p`):`cli/print-main.ts` 导出 `runPrintOnce`(可测直调),`npm run agent:print -- [--json] "问题"`;未知角色/空输入诚实报错
- 自测的零业务回归断言:原生角色提示词不含业务词(市场调研/Listing/SKU/电商)

### ② 真实渠道适配器(差距清单 #3 收敛)

- **`durable/channel-providers.ts`**:
  - **SlackProvider**:Web API `chat.postMessage`(SLACK_BOT_TOKEN),providerMessageId = 消息 ts
  - **Slack 入站验签**:`v0:{ts}:{body}` HMAC-SHA256 + ±300s 时间窗;**WhatsApp 入站验签**:`x-hub-signature-256` = HMAC-SHA256(appSecret, body)
  - **入站归一**:Slack Events message 事件 / WhatsApp webhook messages[0] → InboundMessage(与 im-adapters 同族);bot 消息/status 回执诚实跳过
- **`channels-native` 接线**:ChannelKind 扩 `'slack'`;默认三 provider;`channels_send` 工具 Slack 面
- 现状澄清:WhatsApp/Telegram **出站**本已是真实传输(fetchImpl 可注入);本版补 **Slack 出站 + 双渠道入站验签/归一**——审计「三平台 mock」口径就此关闭(入站→网关任务编排的管线接线留 v2.4)

### 修复

- CLI 入口守卫 `argv[1]` vs jiti `argv[2]`(控制协议/print 两入口同型修复)
- 启动期协议行缓冲 + 在途帧排干退出纪律(control-server)
- `mailer.outboxDir` 冗余参数清理(outbox 由 stateDir 自动派生);Windows sqlite 清理重试

### 验证

- `npm test` **69 套件全绿,EXIT 0**(v2.2.0 的 68 + 新增 selftest-print-mode / selftest-channel-providers);`npm run typecheck` **0 错误**
- 沙箱边界跳过项口径同 v2.2.0(提权实测已闭环,见 v2.2.0 验证节)

## v2.2.0 — 2026-12-16

**凭据/文档/产物三模块 + npm/git 真实安装器 + 控制 CLI/SDK 接线 + 真实 nodeLoader(对齐竞品差距清单)**

### 新增(竞品差距收敛)

- **credentials-native** — 凭据模块(credentials/identity/account,补 DSH 对照缺口,ADR 0003):env 记账默认不落盘 / opt-in 本地 vault(0600 best-effort)/ 默认脱敏 + 服务面 reveal(不进工具面)/ identity 显式授权门(allowedRefs 白名单)/ account 关联登记;工具面只读 `credentials_list` / `credentials_resolve`
- **documents-native** — 命名文档 + 修订历史(近 10 版)+ 标题/正文/标签检索;工具面只读三件 `documents_list/read/search`
- **artifacts-native** — 产物台账 + 落盘(`<stateDir>/artifacts/`)+ sha256 完整性校验 + 截断诚实标注;工具面只读两件 `artifacts_list/read`
- **package-installers** — npm/git 真实安装器(npm pack + tar 解包 / git clone --depth 1,execFile argv 数组零 shell 注入面);`package-manager-native` 接入:npm/git 源可用,装后按 package.json 归一 name/version(目录改名)
- **控制协议 CLI 入口 + SDK** — `cli/control-main.ts`(stdin/stdout JSONL,stdout 只走协议帧)+ `kernel/core/control-spawn.ts`(`spawnControlClient` + list_sessions 握手 + EPERM 诚实降级)+ `sdk/`(源码 SDK + `scripts/pack-sdk.mjs` 打包,公开发布留人工)
- **node-loader** — 真实 nodeLoader:临时唯一路径 + jiti 直跑(实测 jiti `moduleCache:false` 与 `?query` 击穿均不可靠,弃用);HotHost 增 `resolve(facet)` 依赖重绑 + `dependentsOf` + reload 后 `host/rebound` 事件

### 修复(品牌剥离遗留,既有失败清零)

- `selftest-cli-slash` / `selftest-base-api`:改为测试自建临时知识包夹具(内置 mic-platform 包已随品牌剥离 commit `69d75f4` 移除,断言随之过期)

### 兼容与工程

- Doc 泛型全部 type alias(JsonObject 约束,ADR 0002 预警口径);mutate 回调显式 `return true` + 返回值 JSON 洗白(chord tracker 代理不外漏,防 "settled overlay")
- Windows sqlite 句柄释放竞态:自测清理带重试

### 验证

- `npm test` **67 套件全绿(61 既有 + 6 新增),EXIT 0**;`npm run typecheck` **0 错误**
- **真实执行验证(提权实测,0 跳过)**:`selftest-package-installers` **11 断言全过**(npm pack → tar 解包 → git clone --depth 1/#ref → 门面 install/list/uninstall 全链);`selftest-control-spawn` **8 断言全过**(spawn CLI → list_sessions 握手 → prompt 往返)
- 提权实测揪出并修复 3 个真实缺陷:① tar `-C` 前未建 target 目录 ② CLI 入口守卫用 `argv[1]`,jiti 直跑时脚本在 `argv[2]`,入口从未启动 ③ 启动期到达的协议行被 readline 丢失(客户端先于内核就绪写行)——已加启动期行缓冲 + 在途帧排干退出纪律
- 受限沙箱内跑 `npm test` 时,上述两段仍会显式跳过(子进程管道 spawn EPERM,DSH 文档边界)——不冒充通过,以提权实测为准

## v1.2.0 — 2026-10-24

## v1.2.0 — 2026-10-24

**AutoManus 接入闭环 + 三平台扩展（IM / 插件 / 数据库）+ 桌面与移动端**

### AutoManus 接入
- 入站闭环：`POST /webhooks/automunas/:domain`（验签 → 契约 → 幂等 → 建任务）
- REST 客户端 `automunas-plugin/client.mjs`：工单/订单/RFQ 读写；配置 `AUTOMUNAS_BASE_URL/TOKEN` 自动装配 10 个业务工具
- Webhook × 任务：入站建任务 + `task.event` 出站
- 文档：接入说明 + Supabase 推送示例（Edge Function / pg_net / outbox）

### 平台扩展
- IM 适配器：飞书 / 企业微信（验签 + 入站归一 + 出站格式）
- 插件注册表：本地安装/启停/移除 + `plugin_list`
- 数据库工作台：SQL / REST 适配器 + 只读守卫 + `db_adapters|db_schema|db_query`

### 客户端
- 桌面壳 `desktop/`（Electron 33）：窗口/菜单/健康检查/连接设置/electron-builder 配置
- 移动端：`panel-next` 响应式抽屉 + PWA（manifest / sw / icon）
- React 原型：10 页 + SSE 实时刷新 + 审批/发消息/Webhook 操作

### DSH 路线
- 通用 Agent 面板 `/agent-dsh`：托管 PI `panel/` 静态资源，API 继承业务/连接/知识包/通知/Persona/Webhook/洞察 + **任务/审批/网关**（模板/数据/计量仍降级）
- 对齐上游 `dsh-v0.2.1-rc.3`（master `22ddee3`）的 `webServer.register` 插件 API

### 质量
- `npm test` 27 套全绿；`npm run typecheck` 0 错误
- 任务书 62/62

## v1.1.1 — 2026-10-24

**UI 统一（发布后打磨）**

- 业务清单 / 连接 / 消息网关 / 任务 / 数据页统一 SwiftUI 风格：毛玻璃卡片、14px 圆角、胶囊状态、hover 反馈
- Persona 规则改为独立规则块；概览统计卡统一毛玻璃
- Webhook 表单改为两列栅格 + 字段标签

## v1.1.0 — 2026-10-23

**PI 路线（pi-mono code 模式）底座补全 + 中国制造网业务插件**。

### 纯 Agent 底座（durable/）

- **`business-registry.ts`**：业务清单（业务线/状态/阶段/主责/KPI），
  append-only `business.jsonl`、重启回读、`business_list` 只读工具、写仅宿主/UI
- **`connections-registry.ts`**：连接（账号/渠道/数据源 + 健康巡检），
  append-only `connections.jsonl`、`markChecked`、`connection_list` 只读工具
- **`projections.ts`**：新增 `GET/POST /api/businesses`、`GET/POST /api/connections`、
  `GET /api/tasks` 增加 queue 投影、`POST /api/tasks`（频道→任务，仅宿主/UI）
- **入站附件（星轨模型）**：`durable/message-gateway.ts` 附件原始字节落盘到
  `<stateDir>/inbox/<channel>/<date>/`，jsonl 只存元数据；`POST /api/channels/:id/message`
  支持 `attachments[{name,base64,mime}]`（≤10 个/≤5MB；出站附件拒绝）；面板显示附件

### 业务插件（mic-plugin/，opt-in）

- 产品/询盘/供应商/寻源四条管线 + 六类异常 + 简报；19 工具（读 6 / 写 13），
  写工具并入审批写名单；业务清单默认留空（非业务化），按需显式登记
- 领域实现为原生 ESM（`store.mjs` / `tools.mjs`），`durable.ts` 负责 TypeBox 装载

### DSH 路线适配（dsh-plugin/，起步）

- `dsh-plugin/index.mjs`：Cordis 插件，把同一份 `mic-plugin` 领域实现接入 DSH
  （19 工具；读免审 / 写 `tools/pre-execute` 审批；系统提示词注入四条管线与六类异常）
- 覆盖 `dataDir` 可指定数据目录；关闭时落盘；面板/业务清单/连接底座待后续接入

### 知识包底座（durable/knowledge-pack.ts）

- runtime-knowledge 式：`knowledge/<pack>/pack.json` + Markdown 条目，含版本、可选 sha256 完整性校验、标题/标签/正文检索
- 只读三工具 `knowledge_list` / `knowledge_search` / `knowledge_read`；写能力不开放
- `AR_KNOWLEDGE=1` 加载仓库 `knowledge/` 根目录（支持多包）；内置 `knowledge/mic-platform`

### 站内信 / 系统通知分离（durable/notification-center.ts）

- 站内信**持久化** `notifications.jsonl`（类型/标题/正文/级别/payload/已读），跨重启、未读计数
- **系统通知瞬时**：`system()` → `onSystem` → dataBus `notification.system`，不落盘（对齐 AutoManus 两类通知分离）
- 只读工具 `notification_list`；写（push/markRead/markAllRead）仅宿主/UI
- API：`GET/POST /api/notifications`、`POST /api/notifications/:id/read`、`POST /api/notifications/read-all`；CLI `/notifications`

### Persona 硬规则（durable/persona.ts）

- 内置 `default` / `ops` / `analyst`；支持 `dirs` 加载自定义 `persona.json`
- 当前 persona 持久化到 `<stateDir>/persona.json`；**切换仅宿主/UI**（`/persona <id>`）
- 只读工具 `persona_list`（当前 persona + 规则）；把「一次只推进一步 / 数字说话 / 数据不足如实说」收进可切换规则

### 网络钩子（durable/webhook-gateway.ts）

- **出站**：订阅 topics → HMAC-SHA256 签名投递 → 指数退避重试 → 死信；投递记录 `webhook-deliveries.jsonl`
- **入站**：`POST /webhooks/:source` 验签（`sha256(timestamp.body)` + 时间窗 ±300s）+ event-id 幂等；通过后交宿主映射（消息→网关 / 任务→队列）
- 只读工具 `webhook_list` / `webhook_delivery_list`；订阅/启停/删除仅宿主/UI
- API：`GET/POST /api/webhooks`、`DELETE/PUT /api/webhooks/:id`、`GET /api/webhooks/deliveries`

### 业务洞察底座（durable/insight-engine.ts）

- 信号（`entity/metric/value/at`）→ 规则（`threshold / trend / stagnation / missing`）→ 洞察（严重级 + 证据）
- 确认状态持久化（`insight-acks.jsonl`）；规则可增删
- API：`GET /api/insights`、`POST /api/insights/signals|ack|rules`；CLI `/insights`
- 只读工具 `insight_list` / `insight_rules`；业务注入信号与规则，底座不解释业务

### AutoManus 接入地基（automunas-plugin/）

- `contracts.mjs`：5 个事件域（support/orders/rfq/creator/deploy）+ 版本校验 + 幂等键 `domain:id:v1`
- `idempotency.mjs`：append-only 幂等键存储 + `once()`（事件重放不重复写回）
- `state-machines.mjs`：工单/订单/RFQ 状态机 + 守卫（草稿、运单号、2 家报价、PO 号）
- `sla.mjs`：SLA 扫描（超时/临期/终态跳过）+ 任务化
- `outbound.mjs`：企微/钉钉/邮件/JSON 格式化 + HMAC 签名 + 单次投递
- `tools.mjs`：10 个业务工具（工单/订单/RFQ，5 读 / 5 写；写并入审批）
- `config.mjs`：宿主 env 凭据（不落盘，输出 mask）
- `tenancy.mjs`：org → stateDir / 连接 id（严格 org 白名单，禁路径穿越）

### 扩展与集成（v1.1.2 开发中）

- `durable/im-adapters.ts`：飞书 / 企业微信验签、入站归一、出站格式化
- `durable/plugin-registry.ts`：本地插件安装/启停/移除 + `plugin_list` 只读工具
- `durable/db-workbench.ts`：SQL / REST 适配器统一只读查询 + 写关键字守卫 + `db_adapters|db_schema|db_query`
- **AutoManus 入站闭环**：`POST /webhooks/automunas/:domain` → 验签 → 契约归一 → 幂等 → 建任务
- `automunas-plugin/client.mjs`：AutoManus REST 客户端；配置 `AUTOMUNAS_BASE_URL/TOKEN` 后自动装配 10 个业务工具（写并入审批）

### PI code 模式命令面

- `/business` `/connections` `/mic`；`/task new <频道> <标题>`、`/task [list]`
- code REPL 默认 = 非业务化底座；`AR_CRM=1` / `AR_MIC=1` 显式开启业务插件

### 面板（附带投影）

- 新增「业务清单」「连接」页；消息网关页支持「从频道建任务」
- 新增「知识包」「通知」「Persona」「Webhook」四页：知识包检索/条目、站内信未读/已读、Persona 切换、Webhook 订阅/启停/删除/投递记录
- CRM 未装配时自动隐藏「CRM 客户」「驾驶舱」入口（CRM 属业务插件，不进标准 Agent）
- SwiftUI 风格主题：SF 字体栈、16px 连续圆角、半透明材质、胶囊控件；Webhook 表单改为栅格字段
- 新增原生客户端骨架 `clients/swiftui/`（macOS 13+）：概览/任务/通知/Webhook/Persona/知识包/洞察
- 新增底座 API：`GET/PUT /api/persona`（Persona 列表/切换）、`GET /api/knowledge`（包/检索）、`GET /api/knowledge/:pack/:entry`（条目全文）

### 测试与验证

- 新增 `selftest-business`（24）、`selftest-connections`（20）、
  `selftest-channel-task`（18）、`selftest-mic`（18）、`selftest-cli-slash`（23）、`selftest-dsh`（18）、`selftest-knowledge`（14）、`selftest-notifications`（21）、`selftest-persona`（12）、`selftest-base-api`（12）、`selftest-webhook`（24）、`selftest-insight`（19）
- `npm test` 全量链纳入以上 12 套；`npm run typecheck` 0 错误（已加大 Node 堆，避免大仓 OOM）

## v1.0.0 — 2026-10-17

**durable 底座重写**(PLAN-v3,`@earendil-works/pi-durable` ^1.3.0):会话层从自研
rollout/session 整体切换至 pi-durable 事件溯源底座 —— 提交即落盘、进程崩溃重开
自动续跑、requestId 幂等重放;能力/审批/自治从「内核插件」重写为「durable
Extension」,品牌装配切换至新底座。

### durable 底座 (durable/)

- **`app.ts` 装配**:`createDurableApp({stateDir, model?, extensions?})` ——
  BYO 模型走 OpenAI 兼容 provider('ar-byo'),缺省 faux 兜底;
  storage 落 `<stateDir>/conversations`;返回 harness/root/model/storage/registry/close
- **`projections.ts` 投影层**:durable 控制台投影 —— pi-web 面板托管 +
  /api 只读投影 + SSE 事件流,web-console 数据源切换至 durable
- **`autonomy.ts` 自治三档**:observe(写工具拦截)/ draft(过审批闸门)/
  act(免审放行)—— 语义与 v0.7 Agent Mesh 对齐,实现落于 durable Extension

### durable Extension (extensions/)

- **`capability-runtime.ts`**:能力三件套 durable 化 —— data_pull/data_upload
  (免审,append-only 数据总线)+ capability.metrics(按日 token 落盘回读)
- **`approval-audit.ts`**:审批闸门五态(UI true/false、headless deny/allow、
  非审批 policy 早退)+ 决策条目自动写 audit.jsonl

### 品牌装配切换

- `host/brand-app.ts`:新增 `createDurableBrandApp`(async 新核装配,三
  Extension + durable 控制台);legacy `createBrandApp` 保留并存
- `host/brand-main.ts`:品牌启动入口(npm run brand)切换至 durable 装配

### 测试与验证

- 新增 `test/selftest-durable.ts` **12 项**:落盘 pi.user/pi.assistant、
  重开续跑、requestId 幂等、嵌套 executeTool(双 execution 审计)、审批闸门
  五态、审计落盘、自治四用例、日预算回读、日预算拒绝端到端(带防假阳性
  断言:超限执行必须 isError 且不落数据总线)
- 新增 `test/smoke-kill-restart.ts` 端到端冒烟(真模型):victim 子进程
  第 2 轮 admit 后崩溃(不 close)→ 重开同 stateDir 三断言:第 1 轮转录
  完整 / 第 2 轮 resume 续跑完成 / requestId 重放幂等;
  DEEPSEEK_API_KEY 自动接 deepseek-flash,重开与 victim 同一真模型
- `npm test` 两段式(legacy 129 + durable 12 = **141 项全绿**);
  `test/selftest.ts` 尾部强制 process.exit,修复 handle 泄漏导致的
  挂起(两段式 `&&` 链此前无法进入第二段)

## v0.9.0 — 2026-10-17

**品牌首发:Adventureretail 品牌客户端**(pi-kernel v2 底座 + 品牌外壳,
不带业务插件;对外口径「开箱即用 + 能力持续更新」,500 RMB 预算框首发)。

- 新增 `plugins/capability-runtime.ts`:首发 MVP 三件套 —— 数据下拉(data_pull)
  / 数据上传(data_upload)/ 能力 token 计量(capability.metrics;按日落盘
  capability-tokens/<date>.jsonl,重启回读恢复账本;data_pull/data_upload 免审,
  append-only 落数据总线,总线本身即审计)
- 新增 `host/brand-app.ts` + `host/brand-main.ts`:品牌装配入口(npm run brand),
  控制台默认 http://127.0.0.1:8900,BYO 模型走 AR_MODEL_* 环境变量,
  每日 token 预算 AR_TOKEN_BUDGET
- `plugins/web-console.ts`:/api/metrics 对接 capability.metrics 服务,在场输出
  真实快照,不在场保持诚实零值
- `host/pi-kernel-extension.ts`:pi 扩展切换至品牌装配(createBrandApp)
- `host/kernel-app.ts`:KernelAppOptions 新增 demo 装配选项(品牌产品传 false 剔除演示插件,默认 true)
- `panel/`:品牌控制台静态面板(vendored 溯源见 SOURCE.md,web-console panelDir 托管)
- `.env.example`:补 AR_* 品牌客户端配置说明
- `test/selftest.ts`:新增 5 项品牌测试(装配面/计量持久化/上传/下拉/控制台),
  124 → 129

## v0.8.0 — 2026-10-16

**底座升级 P1**(pi-kernel-v2 路径一):devDependency
`@earendil-works/pi-coding-agent` 从 0.84.3 跨大版本升级至 **1.3.0**。
经引用面盘点,全仓唯一粘合点 `host/pi-kernel-extension.ts` 所用的
ExtensionAPI / registerTool / registerCommand / on(session_start|session_shutdown) /
ctx.ui(confirm|notify) / hasUI / AgentToolResult 在 1.3.0 中签名全部兼容,
桥接层零改动。回归:typecheck 零错误 + selftest 124 项全绿。

- 移除 trial 实验脚本(trial:store-connections / capability-market /
  data-providers)及 trial/ 目录 —— 品牌产品线不带业务实验面
- 建立 `adventure-brand-agent` 分支:品牌 agent 首发产品开发线
  (pi-kernel v2 底座 + Adventureretail 品牌外壳,不含业务插件)

## v0.7.0 — 2026-08-26

**Agent Mesh 治理化委派**(BL-KERNEL-v1 基线 M2):agent 调 agent 从
「无机制的自由组合」升级为「受治理的委派」—— 委派即工具调用,走咽喉点,
深度、自治、预算三重约束,血缘全审计。吸收 GrokBuild 的一层嵌套刹车
( subagent one-level nesting)并补齐其缺失的治理面。

### 委派机制(plugins/agent-host.ts + kernel/core/agent-runner.ts)

- **`agent_delegate` 工具**:父 agent 把自包含任务委派给子 agent;
  子 agent 独立无状态运行(history 模式),只回传结果摘要,
  父上下文不被中间过程撑爆(吸收 GrokBuild 摘要回传)
- **调用方身份不可伪造**:`ToolContext.caller { agentId, depth }` 由
  AgentRunner 在工具调用时注入,外部直接调 `agent_delegate`(无 caller)被拒,
  模型无法伪造身份绕过刹车
- **一层嵌套刹车**:子 agent(depth=1)不可再委派,防 agent 环与
  预算套利;自委派同样被拒
- **自治单调性**:子 agent 自治等级不得高于父(observe ≤ draft ≤ act),
  作用域只可收紧不可放大 —— observe 的父不可能借委派产出 act 的子
- **预算父子组合**:子运行前先做父预算预检(先于任何模型调用,
  事件 `via:delegation` 留痕);运行花费同时计入子账本与父账本,
  委派不是预算绕道

### 血缘审计(plugins/audit-log.ts)

- **`agent/delegated` 事件**:记录 parent/child/depth,进审计 JSONL
- **agent 事件族全量审计**:`agent-tool-call` / `agent-paused` /
  `agent-budget-exceeded` 纳入记录,与 `tools/*` 条目并读即可回放
  完整 mesh 调用链

### 零售 agent 模板升级(retail-plugin/plugin.ts)

- **retail-ops** 新增 `agent_list` + `agent_delegate` 白名单;
  systemPrompt 指导「数据归因、深度分析类任务优先委派给 retail-analyst,
  任务描述需自包含,基于其回传摘要再决策」
- retail-analyst 保持 observe 只读,无委派权(叶子节点)

### 测试(test/selftest.ts)

- 新增 Agent Mesh 测试块 6 项:委派端到端(摘要回传+事件族+审计链)/
  预算父子组合 / 父预算耗尽委派预检 / 一层嵌套刹车 / 自治单调性 /
  自委派与外部调用拒绝
- 新增 retail-ops 委派 retail-analyst 端到端测试(摘要回传再决策 +
  预算父子组合落到零售模板)
- retail-ops 模板断言同步 10 → 12 工具
- selftest 117 → 124 项断言

## v0.6.0 — 2026-08-26

**零售域插件 + 平台连接器**(BL-KERNEL-v1 基线 M1 收口):内核从「CRM 单业务样板」
进化为「多业务域并存」——零售插件照 crm-plugin 契约复制,新增平台连接器形态,
验证「连接器 → 数据总线 → 业务本体 → 审批闸门 → 事件投影 UI」全链路。
内核目录零改动,全部能力落在插件内。

### 零售数据本体 (retail-plugin/store.ts)

- **六类实体以 productId 反链**:商品(中心,`prd_`)/ 价格快照 / 库存 / 日销 /
  评价 / 广告;单一 store.json 落盘,构造读盘、写后落盘
- **四投影**:商品全景(档案+价格历史+库存+近 14 天日销+评价+广告)、
  销售统计(分日补零 / 分商品排行 / DoD / WoW 环比,基期为 0 返回 null)、
  五类异常扫描(断货 error / 低库存 warn / 差评 / 价格倒挂 / 广告超耗 error /
  销售骤降)、每日简报(统计 + 管线分布 + 异常清单 + 分级预警文案)
- **价格快照不可变**:只追加不覆盖,oldPrice 链指向上一价;
  `updateProduct` 直接改写 listPrice 被守卫拒绝,变更必须走 `recordPrice`

### 零售业务插件 (retail-plugin/plugin.ts)

- **10 个工具:读 5 免审 / 写 5 全审批** ——
  读:`retail_product_list/get`、`retail_sales_stats`、`retail_anomaly_scan`、
  `retail_daily_brief`;写:`retail_product_create`、`retail_price_change`、
  `retail_inventory_restock`、`retail_review_reply`、`retail_pipeline_move`
- **改价红线双重守卫**:降幅 > 20% 必须显式携带 `confirmDeepDiscount: true`
  (工具内硬闸 —— ParamCondition 无法表达依赖 store 状态的跨字段相对幅度);
  旗标进审计 JSONL;execpolicy 无条件 ask 兜底
- **商品管线**(`retail.pipeline`):开发中→在售→清仓→下架;
  守卫:上架前需价格 + 库存齐备;清仓下架前需库存清零
- **autoSku**:订阅 databus `retail.ingest`(平台统一契约),未知 SKU 自动建档
  stub(source=platform-auto),按 kind 分流落库 —— 对应 CRM autoLead
- **每日巡检**:cron 每日 08:00 简报落盘 `briefs/YYYY-MM-DD.json` +
  预警上 `retail.alert` 数据总线;`retail` 命令总览
- **agent 模板工厂**:`retail-analyst`(observe,5 读工具,反幻觉 prompt)/
  `retail-ops`(draft,10 全工具,写全审批)

### Whatnot 平台连接器 (retail-plugin/whatnot.ts)

采集层先行(只读;写操作按红线走内核审批工具层):

- **`RetailIngestPayload` 接入契约**:kind 判别(product/sales/inventory/review/ad/
  price)—— 未来所有平台连接器的公共契约
- **GraphQL 客户端**:Bearer 认证、cursor 分页循环 + maxPages 防呆(默认 10)、
  Money 对象容错解析、token 缺失 / GraphQL errors / HTTP 失败全部 fail loud
- **syncListings**:每个 listing 发布三条消息(product 建档 / inventory 水位 /
  price 平台价);**syncDailyOrders**:订单按 SKU×日期聚合为每日销量
  (直播形态一单多 SKU 逐 item 拆分)
- **零钥匙纪律**:token 从 options / 环境变量注入,`fetchImpl` 可注入 mock 驱动
  (Whatnot Seller API 2026-06 起冻结新申请,联调前需确认凭证)

### 零售 Web 面板 (retail-plugin/web.ts)

- 只读投影 + SSE 事件流 + token 鉴权(照 crm-web 契约):
  统计 / 商品管线看板 / 异常清单 / 简报预警 / 商品全景(价格快照/库存/评价/广告)
- `POST /api/tool/:name` 经内核咽喉点(写操作走审批闸门,headless 默认拒绝)
- XSS 防护:动态内容一律 textContent 注入

### 装配与文档

- `KernelAppOptions` 新增 `retail` / `retailWeb` 装配项;
  `retail-plugin/index.ts` 门面统一导出
- README 新增零售插件章节;架构图与目录树更新
- 自测从 94 项扩至 **117 项**:store 7 + whatnot 6 + plugin 9 + web 1;
  全部 mock 驱动,不依赖 LLM、外部 API 与 pi

## v0.5.0 — 2026-08-26

**Agent 运行时 + OpenAI 兼容网关**(吸收 OpenClaw Agent Runtime / openai-http,
Automunas 声明式模板与成本纪律):内核从「工具的宿主」进化为「agent 的宿主」——
用一份声明式模板定义 agent,ReAct 循环跑在咽喉点之上,并把整个内核暴露成一个
OpenAI 兼容模型端点,Cursor / Continue / 任意 OpenAI 客户端可直接接入。

### Agent 运行时 (kernel/core/agent-runner.ts + plugins/agent-host.ts)

- **`AgentDefinition` 声明式模板**(Automunas 统一 Agent 定义)—— `id` / `role` /
  `systemPrompt` / `allowedTools` 工具白名单 / `autonomy` 自治等级 /
  `models` failover 链 / `temperature` / `maxTokens` / `maxSteps` /
  `budget`(requestsPerDay / tokensPerDay)/ `skills`;
  `validateAgentDefinition` 构造期校验,非法模板 fail loud 拒绝启动
- **ReAct 工具循环** —— 模型 ↔ 工具往复:tool_calls 声明(带参数 schema)→
  经 `executeTool` 咽喉点执行 → 结果以 `tool` 角色消息回喂 → 直到最终文本回复;
  `maxSteps` 步数上限防失控;每步 `agent/tool-call` 事件 + 审计闭环
- **自治等级三档**(Automunas 权限阶梯)——
  `observe`:写工具直接拒绝并把拒绝原因回喂模型(只读 agent);
  `draft`:写操作走审批闸门(默认形态);
  `act`:`ToolContext.approvalExempt` 豁免审批直执行,审计留痕 `via:policy`
- **模型 failover 链**(OpenClaw model-fallback)—— 主模型失败自动切备用,
  返回值携带实际服务模型;链上全部失败才向上抛
- **成本护栏** —— `CostLedger` 按日落盘:`requestsPerDay` / `tokensPerDay` 超限
  抛 `AgentBudgetError` 拒绝运行,`agent/budget-exceeded` 事件上报
- **全局熔断**(管理员一键暂停)—— `agent_pause` / `agent_resume` 工具;
  暂停期间一切模型调用抛 `AgentPausedError`,不烧一分钱
- **双运行模式** —— 会话模式(内核 Session + rollout 记账 + 上下文预算折叠)与
  无状态模式(调用方自带完整历史,网关用)
- **agent-host 工具集** —— `agent_run`(经咽喉点跑一个 agent,白名单外工具拒绝)/
  `agent_list` / `agent_cost_status`(预算余量)/ `agent_pause` / `agent_resume`;
  工具描述携带完整参数 schema,模型可见

### OpenAI 兼容网关 (plugins/openai-gateway.ts)

把内核暴露成 `POST /v1/chat/completions` 模型端点(**model 字段即 agentId**),
OpenClaw openai-http 形态:

- **流式与非流式** —— `stream: true` 走 SSE chunk 帧 + `[DONE]`;非流式聚合一次性返回;
  usage 帧透传
- **`GET /v1/models`** —— agent 清单投影,OpenAI 客户端的模型发现可直接用
- **`x-session-id` 会话模式** —— 携带该头则 rollout 记账、上下文跨请求延续;
  缺省无状态
- **鉴权与健康检查** —— Bearer token;`GET /health` 存活探测免鉴权(负载均衡 probe 惯例)
- OpenAI 协议消息(含 `tool_calls` / `tool` 回指)↔ 内核 `ModelMessage` 双向转换

### model-client 协议升级

- `ModelMessage` 支持 `toolCalls` / `toolCallId` / `toolName`(assistant 发起、tool 应答)
- `ModelCompleteRequest.tools: ModelToolSpec[]` 工具声明 + `toolChoice`;
  SSE 流式解析 tool_calls 增量拼装

### 其他

- `KernelAppOptions`:新增 `agents`(模板清单)与 `openai`(网关配置)装配项;
  配置 agents 即启用 Agent 运行时,再配 openai 即对外提供模型端点
- 事件族:`agent/started | tool-call | finished | paused | budget-exceeded` 进总线与审计
- 修复:`describeTools()` 元数据缺 `parameters`,导致模型看不到工具参数 schema
- 架构自测扩至 **94 项全绿**(+14:模板校验 / ReAct 循环 / 自治三档 / failover /
  成本护栏 / 熔断 / 白名单 / 步数上限 / 网关协议四组)

## v0.4.0 — 2026-08-21

**Codex 吸收 + 三总线齐备 + CRM 落地**:内核吸收 openai/codex 的会话引擎与安全模型,
补齐事件总线之外的数据总线与流程总线(军需官规划),并以一个通用 CRM 插件验证全链路。

### Codex 吸收层 (kernel/core/ + execpolicy)

- **`rollout.ts` append-only 会话日志** —— 会话创建/回合/步骤逐条追加 JSONL;
  断点续写(resume 重建元数据与上下文)、半行容错(并发写入跳过残行)
- **`context.ts` ContextTracker** —— token 预算(chars/4 启发式)+ compact 折叠:
  最旧非保护项折叠为单条摘要原位插入(摘要可被再折叠,连续 compact 自然合并);
  全部受保护时返回 null(fail safe);`context/compacted` 事件上报
- **`turn.ts` Session/Turn 会话引擎** —— 一个 Session 一段持续交互,一个 Turn 一回合
  原子交互;回合串行(同会话并发回合被拒);输入输出自动进上下文,超预算自动折叠;
  跨内核实例 resume 从 rollout 完全重建(事件溯源)
- **`model-client.ts` 模型客户端** —— OpenAI 兼容 SSE 流式聚合,onDelta 增量回调,
  usage 解析;429 指数退避重试(采纳 Retry-After)、400 fail fast、外部 signal 中止不重试
- **`execpolicy.ts` 声明式策略引擎** —— allow/deny/ask 三态裁决,规则构造期校验
  (fail loud:空 tool/非法 verdict/坏正则/未知操作数);匹配支持工具前缀 +
  参数条件(eq/ne/gt/lt/in/regex),首条命中即裁决;ask 经审批闸门转人工
- **`plugins/web-console.ts` web 控制台** —— 「UI 只是事件订阅者」:静态面板 +
  `/api/overview|sessions|audit` 只读投影 + `/events` SSE 实时事件流;
  单会话 rollout 回放(会话可完整重建)

### 数据总线 (plugins/data-bus.ts)

与 EventBus 的分工:EventBus 负责进程内瞬时协调,DataBus 负责持久化数据流动。

- **topic 路由** —— `channel.whatsapp` / `crm.alert` 层级 topic;订阅支持精确 /
  前缀通配(`channel.*`)/ 全量(`*`),与 webhook-host / web-console 的 topic 语义同构
- **持久化与回放** —— 每条消息按序追加 JSONL,重启后回放恢复 seq;迟到消费者
  `replay(pattern, sinceId)` 补课
- **投递隔离** —— 单个订阅者异常不影响其他订阅者;`databus/published` 事件
  经 EventBus 让审计/面板看到数据流动

### 流程引擎 (plugins/workflow.ts)

声明式状态机,与 execpolicy 同一设计哲学:规则构造期校验,运行期只做裁决。

- **状态不双写** —— 状态本体由业务存储持有(如 crm.store 的 client.stage),
  引擎只做迁移合法性裁决、守卫执行、append-only 推进历史
- **守卫(guards)** —— 迁移可挂守卫函数,返回拒绝原因即阻断
- **事件族** —— `workflow/defined | advanced | rejected` 上报总线,历史即流程审计日志

### CRM 业务插件 (crm-plugin/,吸收 Automanus / Comp AI / Macro 三样板)

通用客户管理,验证内核全链路;不含任何行业逻辑。

- **store** —— 客户/跟进/任务/渠道消息四实体,文件持久化,时间线聚合,每日简报
  (跟进冷却 / 逾期任务 / 新线索积压预警)
- **工具集(10 个)** —— 读免审(`crm_client_list/get/stats/daily_brief`)+
  写审批(`crm_client_create/update`、`crm_followup_add`、`crm_task_create/complete`、
  `crm_pipeline_move`)
- **销售管线** —— `crm.pipeline` 流程定义:新线索→已接触→已报价→谈判中→已成交/已流失;
  守卫示例:进入谈判需已有报价记录
- **渠道零录入**(Automanus)—— 订阅 databus `channel.*`:已知联系人按 email/电话
  归档进时间线,未知联系人自动建新线索(来源自动标记渠道)
- **每日巡检** —— cron 每日 08:00 生成简报落盘 + 事件上报
- **web 面板**(crm-plugin/web.ts)—— 统计 / 管线看板 / 待办 / 简报预警 / 客户时间线;
  SSE `crm/*` 实时事件;token 鉴权;`POST /api/tool/:name` 经内核咽喉点调工具
  (写操作走审批闸门)

### 其他

- `KernelOptions.contextBudgetTokens`(默认 32000):会话上下文 token 预算
- `KernelAppOptions`:新增 `policyRules` / `model` / `web` / `crm` / `crmWeb` 装配项;
  data-bus + workflow 常驻装配(通用机制)
- 修复:ContextTracker `overBudget` 边界(用满即超)、compact 事件上报
  ReferenceError、resume 后 createdAt 恢复
- 架构自测扩至 **80 项全绿**(+32:rollout/context/session 三组、execpolicy 四组、
  model-client 四组、web-console 四组、databus 两组、workflow 两组、crm 七组)

## v0.3.0 — 2026-08-21

**订阅与通知**(对标 OpenClaw 数据订阅 + nanobot 邮件服务):内核从「多通道触发的事件枢纽」
进化为「可观察、可外推、可告警」—— 外部不仅能唤起内核,还能实时看到内核在做什么、
在任务失败时收到邮件。

### 事件订阅 Gateway (kernel/events.ts + plugins/webhook-host.ts)

- **`bus.onAny()` 通配订阅** —— 观察流经总线的全部事件(emit 与 bail 皆可见),
  纯观察者语义:返回值忽略、异常隔离,先于具名监听器执行
- **`GET /events` SSE 外推** —— 看板/群机器人/另一个 agent 长连接订阅内核实时事件;
  topic 语法:`*` 全量 / `tasks/*` 前缀 / `kernel/ready` 精确,逗号组合
- **posture 管控** —— `allowedTopics` 允许清单(QM 安全文件式策略先行):
  配置后仅清单内 topic 可订阅,越权请求 403;默认(未配置)全放行
- **兼容性细节** —— token 支持 Bearer 头或 `access_token` 查询参数(兼容 EventSource
  无法自定义请求头);15s 注释帧保活;`retry: 3000` 引导断线重连;
  内核 stop 时先结束全部订阅流再关监听
- `eventsEnabled: false` 可整体关闭订阅端点;订阅行为上报总线进审计

### 邮件通知 (plugins/mailer.ts)

- **零依赖 SMTP 客户端** —— AUTH LOGIN / STARTTLS / 465 隐式 TLS / 8bit UTF-8 正文 /
  RFC 2047 B 编码主题(中文不乱码)/ 点填充防 DATA 截断 / 单次会话无连接池状态
- **consentGranted 同意门** —— nanobot 式安全闸门:未显式授予时即使配置了 SMTP
  也降级 MOCK,不触碰真实外发
- **MOCK 模式** —— 未配置 SMTP 或未授予同意时,邮件落盘 `<stateDir>/outbox/*.json`,
  无凭证亦可联调
- **`mailer_send` 工具** —— 外发是写操作,逐封走审批闸门(多收件人逗号分隔);
  `mailer.transport` 服务供其他插件编程式发信
- **任务失败自动告警** —— 订阅 `tasks/finished`(status=error)自动发信 `alertTo`
  收件人;config 级授权免逐封审批,与手动发信的逐封审批互补

### 其他

- `KernelAppOptions.mailer` 装配项:配置后条件加载 mailer 插件,MOCK 落盘目录默认
  注入 `<stateDir>/outbox`
- 审计插件覆盖 `webhook/subscribed`、`mailer/sent`、`mailer/failed`
- 架构自测扩至 **48 项全绿**(+17:onAny 双语义 / SSE 外推与 topic 过滤 / 订阅方
  断连韧性 / posture 越权 403 / 真实 SMTP 会话(假服务器)/ MOCK 降级 / 失败告警 / 审计闭环)

## v0.2.0 — 2026-08-21

**Gateway 化进化**(对标 OpenClaw 触发器体系):内核从「cron 驱动的调度器」升级为「多通道触发的事件枢纽」。

### 触发器体系 (scheduler)

- **统一触发入口 `trigger()`** —— cron / catchup / manual / webhook 四种触发殊途同归,全部走同一条 execute 链路(防重叠/超时/归档/事件)
- **调度策略** —— `enabled` 停用开关、`until` 到期自动退役、`jitterMs` 随机抖动(防同刻雪崩)
- **全局并发上限 `maxConcurrentRuns`** —— 满载时到点任务推迟到下一拍,不丢不炸;显式唤醒不受限(调用方在等结果)
- **运行目录归档 `runsDir`** —— 每次运行获得独立目录(`runs/<task>/<dueAt>-<seq>`),handler 产物可回放
- **任务事件族** —— `tasks/triggered | started | finished | skipped` 上报总线,审计全量记录

### Webhook Gateway (plugins/webhook-host.ts)

- `POST /hooks/<path>`(可选 `Authorization: Bearer <token>`)外部触发入口
- 路由双动作:`task` → 统一触发调度任务(payload 透传 handler);`tool` → 经 executeTool 咽喉点调用工具(静态 params + 请求体合并)
- 安全:默认仅绑定 127.0.0.1;被闸门拦截的工具返回 403 `blocked` 而非 500
- `port: 0` 由系统分配,插件暴露 `boundPort` 供宿主读取

### 其他

- `ToolDefinition.tags`:Gateway 路由标签,`listTools({ tag })` 按标签过滤工具可见性
- `KernelOptions`:新增 `maxConcurrentRuns` / `runArchive`
- `kernel-app` 装配项:新增 `webhook` 配置,条件加载 webhook-host 插件
- 架构自测扩至 **31 项全绿**(+12:统一入口/事件族/防重叠/停用过期拒绝/并发满载推迟/抖动区间/webhook 认证路由触发调用/审计闭环)

## v0.1.0 — 2026-08-21

首个架构基线发布。**纯架构、零业务**:内核只提供机制,一切能力由插件接入。

### 内核五件套 (kernel/)

- **EventBus** (`events.ts`) — `emit` 广播(异常隔离) + `bail` 裁决(串行、返回真值即短路),对齐 Cordis 语义;装配顺序即优先级
- **ServiceRegistry** (`services.ts`) — 懒加载 DI:`define/get` + `inject` 依赖声明,循环依赖检测,逆序 dispose
- **CronScheduler** (`scheduler.ts`) — 5 字段 cron 表达式(通配/步进/区间/星期);单心跳循环驱动;防重叠、单次超时(AbortController)、停机漏跑补跑、lastRun 状态持久化
- **ApprovalGate** (`approval.ts`) — 写操作人工确认;交互模式弹 UI 确认,headless 走策略或默认拒绝;审批决定进审计
- **Kernel** (`kernel.ts`) — 插件宿主 + 生命周期(idle→running→stopped) + `executeTool` 单一咽喉点(闸门/审批/审计自动生效)

### 官方插件 (plugins/)

- **audit-log** — 每次工具调用 pre/blocked/post、审批决定、内核就绪逐条追加 JSONL,`seq` 单调递增,可完整回放
- **tool-gate** — 规则化 allow/deny 工具闸门(bail 监听器),与审批互补
- **demo** — 架构演示:服务+工具+命令+cron+事件最小骨架(非业务,可安全删除)

### 宿主 (host/)

- **kernel-app** — 代码化装配清单(对标 cordis.yml)
- **pi-kernel-extension** — pi 扩展桥接宿主:内核工具/命令 ↔ pi `registerTool`/`registerCommand`,UI 审批翻译为 `ctx.ui.confirm`,`session_shutdown` 时内核自动 stop

### 验证

- 架构自测 19 项全绿(`npm test`,jiti 真实执行,无需 LLM):事件双语义、服务生命周期、cron 解析与触发、咽喉点拦截、审批三态、审计 JSONL、调度持久化、逆序释放、装配

### 已知限制

- 业务插件(CRM 客户管理、TikTok 投放连接器)按同一契约于后续版本接入,不进本包

