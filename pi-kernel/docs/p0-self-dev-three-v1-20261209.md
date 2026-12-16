# pi-kernel · 业务插件剥离 + 对齐竞品（P0/P1/P2）交付记录

> 日期：2026-12-09 · 分支：`adventure-brand-agent` · 基线：`b97fe7c` → 交付头：`31d4938`
> 依据审计报告 `docs/audit-openworker-pimono-gap-v1-20261028.md` 的差距清单逐项收敛。

---

## 〇、一句话

pi-kernel 收敛成**纯标准底座（零业务）**，并把审计报告里 3 个 🔴 结构性差距 + 8 个 🟡/🟢 功能性差距**全部对齐/补上**（唯一延后项：老面板目录物理删除，见 ADR 0001）。

---

## 一、业务插件剥离（先拆）

> 依据口径：「CRM 不是标准件，不要在 [pi-kernel 里]」。底座只提供机制，不含任何业务。

**移出 5 个业务插件** → `D:\Hdhaidong-dev\adventure-business-plugins\`：crm-plugin / retail-plugin / mic-plugin / automunas-plugin / shein-pattern-plugin。

**同步清理**：host/kernel-app.ts、cli/cli-app.ts、cli/slash.ts、host/brand-main.ts、durable/projections.ts 去业务引用；删 11 个业务测试文件；package.json 收口。

commit：`3c4db77`

---

## 二、P0 结构性（3 个 🔴）

| # | 项 | 模块 | 自测 | commit |
|---|---|---|---|---|
| ② | 控制协议 + SDK | control-rpc / control-transport / control-client | 16 项 | `5c46fa8` `2f58d31` |
| ③ | 分发 | package-manager（npm/git/local 三源 + 账本） | 12 项 | `547e364` |
| ① | 扩展热加载 + 契约 | plugin-contract / hot-reload（facet 契约 + 指纹 + 兼容门） | 14 项 | `41a60e3` |

---

## 三、P1 产品化（🟡 功能性）

| # | 项 | 模块 | 自测 | commit |
|---|---|---|---|---|
| ⑥ | task-queue 会话绑定 + 临时提权 | task-queue（sessionBinding/elevate + taskRunSessionId/resolveElevatedMode） | 7 项 | `c96392c` |
| ⑤ | 批量执行器 | batch-executor（per-project 并发调度 + 限流） | 8 项 | `2914ccf` |
| ⑧ | 知识库会话化加工 | processing-session（stage 管线 + 会话留存） | 7 项 | `c2c8cb9` |
| ⑦ | 邮件全链（SMTP 路线） | mailer.createDraftDeliverer + createMailerTransport + cli-app 装配桥接 | 7 项 | `46d4974` `31d4938` |
| ④ | 面板收敛 | ADR 0001 定弃用路线（panel-next 定于一，删除延后） | — | `ec53e89` |

---

## 四、P2 工程

| # | 项 | 产物 | commit |
|---|---|---|---|
| ⑨ | defineDoc 迁移链 + sqlite 后端 | 已由 M0/M1 native 提交完成（task-queue-native / draft-gate-native / message-gateway-native，defineDoc 15 处） | （先前） |
| ⑩ | telemetry 最小 opt-in 契约 | kernel/core/telemetry.ts + 5 项自测 | `ec53e89` |
| ⑪ | ADR 编号化 + 老栈弃用 | docs/adr/0001-legacy-panel-deprecation.md | `ec53e89` |
| ⑫ | 容器化文档 | docs/containerization.md | `ec53e89` |

---

## 五、验证汇总

| 项 | 自测 | typecheck |
|---|---|---|
| P0（②①③） | 42 项 | 0 错误 |
| P1（⑥⑤⑧⑦） | 29 项 | 0 错误 |
| P2（⑩） | 5 项 | 0 错误 |
| 主测试 selftest.ts | 98/0 | 0 错误 |
| durable 自测 | 84/0 | 0 错误 |

---

## 六、提交记录（13 个，均已推送 GitHub）

```
31d4938 feat(mailer): P1-⑦ 装配层自动桥接
46d4974 feat(mailer): P1-⑦ createDraftDeliverer 邮件全链
ec53e89 feat(telemetry)+docs: P2-⑩⑪⑫
c2c8cb9 feat(knowledge): P1-⑧ 会话化加工
2914ccf feat(batch): P1-⑤ 批量执行器
c96392c feat(taskqueue): P1-⑥ 会话绑定+临时提权
b6a72db fix(test): D:/Temp → os.tmpdir()
adf9b37 docs: P0 自研三项交付记录
41a60e3 feat(hotreload): P0-① 扩展热加载 + 契约
547e364 feat(pkg): P0-③ 分发核心
2f58d31 feat(control): P0-② 传输层 + SDK
5c46fa8 feat(control): P0-② 控制协议核心
3c4db77 refactor(kernel): 剥离业务插件
```

---

## 七、遗留（非阻塞）

1. **④ 面板物理删除**：按 ADR 0001 排进后续版本（panel/ 目录移除 + web-console 老壳引用清理）。
2. **P0 v2 深挖**：控制协议 CLI 入口 + spawnControlClient；npm/git 真实安装器（bun/npm install + git clone）；nodeLoader 缓存击穿 + bind 依赖重绑。
3. **⑦ Gmail OAuth**：当前走通用 SMTP（含 Gmail App Password）；Gmail API OAuth 凭据就位后可加。
