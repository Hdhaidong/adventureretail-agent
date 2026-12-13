# durable-host · Adventure Retail agent 持久层宿主（EXPERIMENTAL 脚手架）

**日期**：2026-12-13　**状态**：脚手架（**未安装未运行**——需要 `npm install` + 模型 key）
**作用**：PI DUA 内核的持久层起点——SQLite 会话/任务、崩溃恢复、（下一步）任务图 = 多智能体协作（吴恩达模式④）与说明书「Swarm」承诺的 PI 落地载体。

## 安装与运行（人工执行，agent 不碰凭据）

```powershell
cd C:\Users\HD\adventure-retail\routes\pi\durable-host
npm install                       # 安装 pi-durable 1.10.0 全家桶（已锁版本）
$env:OPENAI_API_KEY="<你的 key>"  # 或改 host.mjs 的 models 段指向 magpie :3425
node host.mjs                     # 起宿主（建 SQLite，无任务即退出）
node host.mjs --task "加载 target-ops 的角色定义并复述" --system ..\..\AGENTS.md
```

- `--db` 默认 `./ar-session.sqlite`（进程重启后同一 db = 同一会话，崩溃恢复）
- 模型：默认 openaiProvider（读 OPENAI_API_KEY）；走 magpie/其他 provider 见上游 `docs/providers.md`、`custom-provider.md`

## 红线落点

- 本宿主 **不注册任何工具**（对话式）——物料落盘走 L2 CLI 路线，两路并存
- 升级到任务图时：每个平台 agent = 一个 child task 节点；写操作仍只允许工作区物料文件

## durable signals / 常驻 cron（已开发，keyless 自检通过 ✅）

`scheduler.mjs` = 自续触发式定时任务（defineTask + sleepUntil + tx.createTask，API 均对照已装 1.10.0 类型定义）：

```powershell
# keyless 自检（+8s 触发一次，干净退出）——已实测通过 2026-12-13
node scheduler.mjs --in-ms 8000 --once --label selftest
# 生产（每周一 09:00 周报；fire 阶段的实际工作需模型通道）
node scheduler.mjs --label weekly-report --in-ms <下周一 09:00 的 epoch> --next-ms 604800000
```

- 自续触发：fire 阶段在 commit 里 `tx.createTask` 下一期（--once 则不续）
- 进程保活由 durable timers 负责（README 明示）；`--once` 模式 10s 后干净关闭
- fire 阶段的**实际工作**（调模型生成简报）= v1.1，需模型通道；标注 TODO 于代码内
- 双路径并存说明：Windows 计划任务（register-cron.ps1，进程级）vs durable scheduler（会话级、
  崩溃恢复、检查点）——企业交付用后者，个人桌面用前者均可

## 多智能体任务图 v2（模式④ 全链路 keyless 实测通过 ✅）

`multi-agent.mjs`：编排器 + N worker 的 durable 任务图——
spawn（tx.createTask, ownership=task）→ workers 并行执行 → **allSettled join**（编排器 park，
子任务全 terminal 唤醒）→ 聚合写 _report.md → terminal。**全流程无模型 key 实测通过（2026-12-13）**。

已确认的 durable API 契约（写代码前必读）：
1. `waiting` 状态必须带 `checkpoint: S`
2. `tx.createTask()` 返回 Promise，commit 回调 async + await
3. `runtime.taskId`（非 task.taskId）
4. 子任务 ownership `{kind:"task", taskId: runtime.taskId}`
5. commit 返回 waiting 后不可再调 runtime 方法
6. join 聚合走文件/确定性路径（ownedTasks 只返回 live）

LLM 推理接入点：worker 的 run 阶段（把文件读写换成 agent 调用即可）。

## 对标与状态

| 项 | 值 |
|---|---|
| 持久层 pin | pi-durable **1.10.0** / pi-ai 1.10.0 / chord 1.10.0（npm 实核 2026-12-13） |
| Experimental | 上游 README 明示 API 无通知变更——升级必须显式改 package.json |
| 模式④ | Task graph + child tasks（未实现，本脚手架之后的第一步） |
| 对标 | OpenWorkers（持久化/日志流）、吴恩达模式④（多智能体） |

## 验证清单（安装后逐项）

- [x] `npm install` 成功（2026-12-13：92 包，**--ignore-scripts**——protobufjs postinstall 被沙箱挡，
      自带预构建产物不影响运行时；缓存用仓库内 `.npm-cache/`，全局 D:\npm-cache 被沙箱挡）
- [x] 导入冒烟：`import('@earendil-works/pi-durable')` 解析出 Harness/createRegistry/MemoryStorage（node 22.23.2）
- [x] **无任务模式起宿主 ✅（2026-12-13，无需 key）**：Harness.open + root() 成功，ar-session.sqlite
      生成（122,880 B，会话 id 1，exit 0）；`--task` 时才要求 key；node:sqlite ExperimentalWarning 为上游已知
- [ ] 带 `--task` 跑通一次问答并落库（需 key）
- [ ] 杀进程重开 → `--task` 续跑（崩溃恢复验证，需 key）
- [ ] 通过后在 dua.md 本节登记日期与结果
- 备注：`host.mjs` 的 key 检查只在 `--task` 时拦截（无任务=纯存储自检）；换 provider 时改 models 段（providers.md/custom-provider.md）
