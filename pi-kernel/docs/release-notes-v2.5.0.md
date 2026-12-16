# pi-kernel v2.5.0 — 树形会话 ADR + 入站编排管线

**发布日期**: 2026-12-16　**上一版本**: v2.4.0(竞品对齐批次Ⅰ)
**性质**: minor(一项架构决策落 ADR + 渠道入站闭环)

## ① ADR 0005:树形会话声明不做(上游对齐矩阵 #3 关闭)

- `docs/adr/0005-tree-sessions-decline.md`
- 决策:**不吸收**上游 `/tree` 树形会话——树形分支破坏 durable 会话的 append-only 审计语义(审批/审计/成本记账挂回合,树=平行真相)
- 替代覆盖:分叉探索 = `control new_session` + experience 跨会话召回 + documents 修订历史
- 否决备选:存储层重写(成本最高收益最低)/ fork 点书签(半吊子语义)
- **对齐矩阵就此无红项**:8 绿 / 2 超越 / 1 部分对齐(MCP 传输面) / 1 声明不做 / 1 依赖漂移提示

## ② 入站编排管线(渠道故事闭环)

- `durable/channel-inbound.ts` — `createChannelInboundRouter`:
  - 验签归一消息(来自 channel-providers 的 `ChannelInboundMessage`)→ **网关收件箱**(`message.received` 落 messages.jsonl,重启回读)
  - **opt-in 任务编排**:`autoTask=true` 时建任务——标题=正文截断(缺省 40 字),instructions 带 `[channel:id]` 来源标记(对齐既有 `/task new` 频道语义)
  - **幂等**:msg.id 进程内去重,重放零副作用;持久账由网关 messages.jsonl 承担
- 完整入站链:webhook 验签(verify*)→ 归一(normalize*)→ **router.handle** → 收件箱(+任务)→ agent 处理 → 外发经 draft-gate/人工
- 半自动红线全程成立:入箱自动、建任务 opt-in、外发必过审批/人工

## 验证

- `npm test` **73 套件全绿,EXIT 0**(v2.4.0 的 72 + selftest-channel-inbound)
- `npm run typecheck` **0 错误**

## 升级指引

- 入站编排:`createChannelInboundRouter({ gateway, taskQueue, autoTask })` — gateway/taskQueue 为服务注入;webhook-gateway 在验签+归一后调 `router.handle(msg)`
- 审计差距账本:三平台 mock(✅ v2.3 关闭)→ 入站验签/归一(✅ v2.3)→ 入站编排(✅ 本版)——渠道线只剩「入站任务的执行面策略」由宿主按需配置
