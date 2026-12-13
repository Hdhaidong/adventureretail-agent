# PI DUA 路线总装 · Adventure Retail agent（PI 双引擎版）

**日期**：2026-12-13　**状态：装配完成，待点火**（差 magpie 代理启动 + PI 首跑实测）

## DUA 定名与持久层选型（2026-12-13 核实）

**DUA = pi-durable（持久层）+ DUAL ENGINE（双引擎）合体**：
- 持久层：`@earendil-works/pi-durable`（MIT，Experimental→1.x）。**latest 1.10.0**（2026-12-12 发布，
  npm 实核）；版本与 pi 同步走（本机 CLI 1.3.0 对齐 durable@1.3.0；新建内核 pin **1.10.0 全家桶**）。
  本机 CLI 1.3.0 **未捆绑** durable（实测 node_modules 无此包）——需 `npm install pi-durable pi-ai chord` 自建宿主。
- durable 带来的内核升级：会话/任务落 SQLite（替代 --session-dir）、崩溃恢复（任务级检查点）、
  任务图+子任务（多 skill 流水线编排）、per-conversation agent（**L1/L2 = 两个 agent 配置**，同存储切换）。
- 限定词：durable README 标 **Experimental（API 无通知变更）**——对外口径必须带；内核 pin 精确版本
  （建议 `pi-durable@1.10.0` 锁死，升级走显式变更）。
- **模式④ 多智能体协作落点（方法对标：吴恩达 Agentic 模式 ④）**：durable 的 Task graph + child tasks
  = 每个平台 agent 一个任务节点、运营总监角色做编排 → 即说明书「Swarm 3-64」在 PI 路线的实现载体。
  状态：**已安装并起宿主成功 + durable signals 已开发 + 多智能体任务图 v2 全链路 keyless 实测通过**
  （`routes\pi\durable-host\`：pi-durable 1.10.0 安装 ✅ + 无任务自检 ✅ + scheduler.mjs 定时任务 ✅
  + **multi-agent.mjs 任务图 ✅**【spawn→并行→allSettled join→聚合→terminal，6 条 API 契约已确认】；
  仅「--task 问答落库 / fire 阶段 LLM 推理」等模型 key）。
  详见 `research/agentic-patterns-benchmark-2026-12-13.md` 与 durable-host\README 验证清单。
- **发布资产**：`desktop\package-ar-agent.ps1` → `dist\adventure-retail-agent-<ver>.zip`（git archive 干净导出，
  实测 69 文件/95.1KB @v2.0.0）——作为 pi-kernel release 的业务事实源资产（owner 上传）。

## 总装清单

| 组件 | 位置 | 状态 |
|---|---|---|
| agent 本体（PI 项目指令） | `C:\Users\HD\adventure-retail\AGENTS.md` | ✅ 已落盘（人设/双引擎定义/红线/技能索引） |
| 技能包（PI 项目发现位） | `C:\Users\HD\adventure-retail\.pi\skills\target-ops\SKILL.md` | ✅ 已落盘，与事实源哈希一致（AF74646C…） |
| 事实源（唯一真相） | `skills\target-ops\` ⇄ DSH 挂载 ⇄ PI 副本 | ✅ 三侧同源 |
| 双引擎启动器 | `routes\pi\dua-launchers.ps1` | ✅ 语法校验通过 |
| **桌面版** | `desktop\ar-agent.ps1` + 桌面快捷入口 `Desktop\AdventureRetailAgent.cmd`（双击→菜单选 L1/L2/冒烟） | ✅ 语法校验通过，2026-12-13 |
| **桌面版口径** | **code 版本即桌面版本**（owner 定，2026-12-13）：PI coding agent 的 TUI 就是桌面形态，双击图标进会话；不做独立 GUI 壳 | ✅ 已按此交付 |
| **一键安装器** | `desktop\install-ar-agent.ps1`：Node/PI/仓完整性检查 + 自动补挂载 + 桌面快捷方式（真桌面 D:\Users\HD\Desktop）+ 模型通道引导 | ✅ 实测（6 OK，快捷方式已落真桌面） |
| **原生面板 v1.1** | `desktop\ar-panel.ps1`（WinForms 窗口）：实时状态（5s Timer）+ **会话日志尾流**（对齐 OpenWorkers dashboard 日志流）+ L1/L2/冒烟按钮 | ✅ NoGui 实测（Capability=11 正确读取） |
| **对齐记分**（2026-12-13） | ChatGPT 桌面：开箱引导✅ 安装器✅ GUI 壳（P2 口径降级）｜OpenWorkers：实时日志流✅ 常驻 crons（durable 路线 pin）｜吴恩达：Agentic 模式 3/4（④ 经 durable 任务图，P1） | 见 research/agentic-patterns-benchmark |
| 运行时 | `C:\Users\HD\.pi\agent\bin\pi.ps1`（PI 1.3.0，D 盘迁移装） | ✅ CLI 可用 |
| 文档 | README（技术路线表 + 引用关系图 + 同步纪律） | ✅ 2026-12-13 |
| 发布 kit | `publish-to-github.ps1` + `.gitignore`（挡 `_research/`） | ✅ 待 owner 执行 push |
| 模型通道 | magpie 本地代理 `127.0.0.1:3425` | ❌ **未监听**——启动 magpie 即通 |
| 损坏扩展 | `extensions\orca-agent-status.ts` / `orca-titlebar-spinner.ts`（0 字节） | ❌ 待人工删除（沙箱不可写 D 盘） |
| PI 首跑实测 | `/skill:target-ops` 端到端 | ⬜ 待上述两项完成后执行 |

## 双引擎定义（对应说明书 v1 §04）

| 引擎 | 启动 | 工具边界 | 说明书映射 |
|---|---|---|---|
| L1 标准引擎 | `pwsh -File routes\pi\dua-launchers.ps1 -Engine L1 -Task "…"` | `-t read`（禁写禁 bash）+ `--no-session` + thinking low | L1 · READ-ONLY 只读自动执行 |
| L2 高性能引擎 | `… -Engine L2 -Task "…"` | `-t read,edit,write`（禁 bash）+ 会话持久化 + thinking high | L2 · WRITE-GATED（写门=仅本地物料落盘）+ 云端规划/文案 |

模型覆盖：环境变量 `AR_L1_MODEL` / `AR_L2_MODEL`；默认走 settings.json（magpie/codex-gpt-6-luna）。

## 红线的 PI 落地（双层）

1. 启动器层：两引擎均 **排除 bash 工具**（allowlist 机制天然实现）；L1 额外禁写。
2. AGENTS.md 层：写边界仅限本仓库内 markdown 物料；禁碰 `.dsh\`、`.pi\agent\`、凭据。
3. 企业交付如需强隔离：容器化三模式（Gondolin / Docker / OpenShell，见 mount.md）。

## 点火步骤（人工，约 3 分钟）

1. 启动 magpie 本地代理（端口 3425）。
2. 删除 `C:\Users\HD\.pi\agent\extensions\` 下两个 0 字节文件：`orca-agent-status.ts`、`orca-titlebar-spinner.ts`。
3. 冒烟：
   `pwsh -File C:\Users\HD\adventure-retail\routes\pi\dua-launchers.ps1 -Engine L1 -Task "加载 target-ops skill，复述角色定义表格，并给出 2026 Target 大促节奏（带核验日期）"`
4. 通过后：把日期/PI 版本登记到 `routes\pi\target-ops.md` 验证表与本文件，DSH 台账 routes.md 同步。

## 口径

对外：Adventure Retail agent 已有 **PI 双引擎版（装配口径）**；不说「已上线」，PI 侧实测完成前
说「DSH 已实测可运行，PI 装配完成待点火」。
