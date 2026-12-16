# pi-kernel v2.3.0 — 原生 agent 零业务化 + 真实渠道适配器

**发布日期**: 2026-12-16　**上一版本**: v2.2.0(凭据/文档/产物三模块 + npm/git 真实安装器 + 控制 CLI/SDK + 真实 nodeLoader)
**性质**: minor(内核组件与能力面新增;含一次零业务边界重构)

## 本版两大主题

### ① 原生 agent 零业务化(host 红线指令:「我要的是原生 agent,不带业务的」)

- **中性内置角色**:`host/native-agents.ts` — `assistant`(零业务提示词:只依据用户信息与已装配工具作答,数字须有来源,写操作过闸)
- **原生入口全部换装**:print / control-server / REPL(agent-native)不再引用业务角色;探针实证的违例(durable 会话 system 段烤入「市场调研员」业务提示词)就此消除
- **20 电商角色迁出标准仓** → 业务仓 **adventure-retail-skills**(commit 163e9d4):
  - `host/standard-agents.ts`(20 角色目录,437 行)
  - `evals/cases.ts`(20 角色行为契约)
  - `test/selftest-standard-agents.ts`(目录契约测试)
  - pi-kernel 内引用 **grep 清零**
- **evals 机制保留、契约外迁**:`evals/fixture-cases.ts` 中性双角色夹具承载 run.ts 机制验证(faux 管线 + 治理守卫);业务契约在业务仓按需回挂
- **print/JSON 单发模式**(上游对齐矩阵 #2 残项闭环,对齐 `pi -p`):
  - `npm run agent:print -- [--json] "问题"` → 文本或 JSON 帧
  - `cli/print-main.ts` 导出 `runPrintOnce`(自测进程内直调,faux 经 onKernel 编排)
  - 诚实语义:空输入/未知角色报错不静默;回合未完成+无回复时显式指路模型通道

### ② 真实渠道适配器(审计差距 #3「三平台 mock」口径关闭)

- **Slack 出站**:`SlackProvider` — Web API `chat.postMessage`,Bearer token,providerMessageId = 消息 ts
- **入站验签**(纯函数,供 webhook-gateway 调):
  - Slack:`v0:{ts}:{body}` HMAC-SHA256(signing secret)+ ±300s 时间窗
  - WhatsApp:`x-hub-signature-256` = HMAC-SHA256(appSecret, body)
- **入站归一**:Slack Events message / WhatsApp webhook messages[0] → `ChannelInboundMessage`(与 im-adapters.ts 同族);bot 消息 / status 回执诚实跳过
- **channels-native 接线**:`ChannelKind` 扩 `'slack'`;默认三 provider(WA/TG/Slack);`channels_send` 工具 Slack 面;审批升级协议对三渠道一致生效
- 现状澄清:WhatsApp/Telegram **出站**在 v2.2.0 线已是真实传输(fetchImpl 可注入);本版补齐 **Slack 出站 + 双渠道入站验签/归一**。入站→网关任务编排的管线接线留 v2.4

## 修复

- CLI 入口守卫 `argv[1]` vs jiti 直跑 `argv[2]`(控制协议/print 两入口同型)
- 启动期协议行缓冲(客户端先于内核就绪写行不再丢失)+ 在途帧排干退出纪律
- `mailer.outboxDir` 冗余参数清理(outbox 由 stateDir 自动派生)
- tar 解包前 target 目录未建(v2.2.0 安装器,提权实测揪出)
- Windows sqlite 清理重试(EBUSY 竞态)

## 验证

- `npm test` **69 套件全绿,EXIT 0**(v2.2.0 的 68 + selftest-print-mode / selftest-channel-providers;selftest-standard-agents 随业务迁出)
- `npm run typecheck` **0 错误**
- 沙箱边界跳过项口径同 v2.2.0(package-installers / control-spawn 真实执行段已在提权实测闭环,0 跳过;受限沙箱内 npm test 仍显式跳过该两段)

## 迁移与升级指引

- **业务方**:20 角色现挂业务仓 `adventureretail-skills/pi-kernel/host/standard-agents.ts`;宿主注入方式不变——`createNativeKernelApp({ agents: standardAgents })`
- **原生用法**:`npm run agent:print -- "问题"`(零业务,中性助手);控制协议入口 `cli/control-main.ts`(零业务)
- **渠道**:Slack 需 `SLACK_BOT_TOKEN`(chat:write);入站验签需 `SLACK_SIGNING_SECRET` / Meta `APP_SECRET`(经 webhook-gateway 调 verify*)
- 上游对齐矩阵:`docs/upstream-alignment-20261216.md`(print-JSON 残项本版闭环;MCP 上游吸收评估/树形会话 ADR 留 v2.4 决策)
