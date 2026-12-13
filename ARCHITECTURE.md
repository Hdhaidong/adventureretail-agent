# Adventure Retail agent · 技术架构白皮书

**版本**：v1.0（2026-12-13）　**维护**：本文件随发布物版本走，改架构必须改这里
**定位**：嘉兴砥石科技商业 agent 的权威技术文档——技术架构 / 内部架构 / 版本 / 技术路线，一次写明白。

---

## 一、一句话定位

**Adventure Retail agent = 不带业务的 agent 内核（pi-kernel）+ 挂载式业务事实源包（本仓），
跑在 PI 双引擎（DUA）路线上，DSH 路线为已实测对照线。**

## 二、分层总览

```
┌─────────────────────────────────────────────────────────────┐
│  交付层  Adventure Retail agent（对外产品名）                  │
├─────────────────────────────────────────────────────────────┤
│  内核层  pi-kernel v2.0.0（不带业务）                          │
│    AGENTS.md 内核版（人设/红线/双引擎/技能加载机制）             │
│    dua-launchers.ps1（L1/L2 引擎切换，工具白名单）              │
├─────────────────────────────────────────────────────────────┤
│  业务层  adventure-retail monorepo（本仓，唯一事实源）          │
│    skills/target-ops（Target 运营官 v0.1）… 9 个可运行 skill   │
│    channels/*.md 渠道事实 · examples 端到端样例 · 台账口径      │
├─────────────────────────────────────────────────────────────┤
│  运行时  earendil-works/pi（MIT，TypeScript）                  │
│    本机 PI 1.3.0（CLI 实测）· Agent Skills 规范 · /skill: 加载  │
│  持久层（内核升级向）pi-durable@1.10.0（SQLite/JSONL，任务图）  │
│  模型通道  magpie 本地代理 127.0.0.1:3425（可按引擎覆盖模型）    │
├─────────────────────────────────────────────────────────────┤
│  对照路线  DSH（DeepSeek Harness）：12 skill 实测 ✅             │
│           claude-code：未启动（上游 license null）              │
└─────────────────────────────────────────────────────────────┘
```

## 三、技术架构（栈）

| 层 | 选型 | 版本 | 核验 |
|---|---|---|---|
| 运行时底座 | `earendil-works/pi`（MIT，TypeScript，Node ≥22.19） | 本机 **1.3.0**（CLI `--version` 实测） | 2026-12-13 |
| 扩展机制 | Agent Skills 规范：`SKILL.md`+frontmatter，`.pi/skills/`·`~/.agents/skills/` 递归发现；`/skill:名字` 强制加载；`/reload` 热刷新 | — | 上游 skills.md 核读 |
| 双引擎 | L1 只读（`-t read`，thinking low，no-session）｜L2 落盘（`-t read,edit,write`，thinking high，会话持久）；**均禁 bash** | 启动器 v2026-12-13 | 语法校验 ✅ |
| 持久层 | `@earendil-works/pi-durable`：SQLite/JSONL 存储、任务级检查点崩溃恢复、任务图+子任务、per-conversation agent | **latest 1.10.0**（npm 实核，2026-12-12 发布；本机 CLI 未捆绑） | 2026-12-13 |
| 模型通道 | magpie 本地代理 `127.0.0.1:3425`（OpenAI/Anthropic 兼容）；模型按引擎覆盖 `AR_L1_MODEL`/`AR_L2_MODEL` | settings 默认 codex/gpt-6-luna | ⚠️ 代理需运行 |
| 权限边界 | PI 无内置权限系统 → 双层落地：启动器工具白名单 + AGENTS.md 写边界；企业交付容器化（Gondolin/Docker/OpenShell） | — | 上游 README 核读 |

## 四、内部架构（组件与引用关系）

**原则：唯一事实源在 `skills/`；DSH 挂载与 PI 副本是镜像；改真相必镜像 + 验哈希。**

```
capability-ledger.md（唯一口径数字，9 个可运行 skill）← AGENTS.md 与 README 引用
        │
AGENTS.md（业务版，本仓根）─→ .pi/skills/target-ops（PI 发现位，镜像 2）
        │                      └→ skills/（事实源目录）
skills/target-ops/SKILL.md（唯一真相）═══ 三侧同源（哈希 AF74646C…）：
        ├── skills/target-ops/            ← 真相（改这里）
        ├── .dsh/skills/target-ops/       ← DSH 挂载（镜像 1，write 工具同步）
        └── .pi/skills/target-ops/        ← PI 发现位（镜像 2）
SKILL.md 内部引用（全部绝对路径）：
        channels/target.md（渠道事实）· marketplace-ops SKILL+service-modules（流程/职能）
        launch-pack-template.md（上市包模板）· examples/e2e-preresearch-pack.md（样例）
        routes/{dsh,pi}/*（挂载适配与验证表）
```

**同步纪律**：改 `skills/` → DSH write 工具镜像到 `.dsh\skills\`（shell 复制被沙箱拒）→
复制到 `.pi\skills\` → `routes\dsh\sync.ps1` 验哈希 → 台账登记。

## 五、版本矩阵

| 组件 | 版本 | 依据/日期 |
|---|---|---|
| 内核发布物 | **pi-kernel v2.0.0**（= Adventure Retail agent 内核，PI DUA） | owner 发布（GitHub，匿名不可核——私有仓 404） |
| 运行时（本机） | pi **1.3.0** | CLI `--version` 实测 2026-12-13 |
| 运行时（上游 latest） | 跟进 upstream（本机 behind，升级显式做） | — |
| 持久层 pin | **pi-durable@1.10.0** 全家桶（chord/pi-ai/pi-schema/pi-codemode/pi-telemetry 同 1.10.0） | npm dist-tags 实核 2026-12-13 |
| 业务技能 | 12 个已可运行 skill（含 4 平台 agent 包：target-ops v0.3 / walmart-ops v0.1 / homedepot-ops v0.1 / wayfair-ops v0.1） | 台账 2026-12-13 |
| 能力口径 | **12 个已可运行 skill**（DSH 实测；各平台包限定词见台账） | capability-ledger 2026-12-13 |
| 引擎定义 | L1/L2 v2026-12-13（dua.md） | 本仓 |
| Node | ≥22.19.0（pi 与 durable 同要求） | npm engines |

## 六、技术路线（三路线状态）

| 路线 | 状态 | 说明 |
|---|---|---|
| **PI DUA（主发布线）** | 装配完成，**待点火** | 内核 v2.0.0 + 业务包挂载；差：magpie 代理启动、删 2 个 0 字节扩展、`/skill:target-ops` 冒烟 |
| **DSH（对照线）** | ✅ 实测可运行 | 12 skill 挂载 + `skill` 工具加载实测（2026-12-13） |
| **claude-code** | ⬜ 未启动 | 上游 license null，商用前不启动（占位声明） |

**双引擎机制**（说明书 v1 §04 → PI 落地）：L1 = READ-ONLY 自动执行；L2 = WRITE-GATED
（写门=仅本地物料落盘）；DUAL ENGINE = 同一事实源两形态切换；持久层升级向 =
pi-durable 的 per-conversation agent 承载 L1/L2 两配置、任务图编排多 skill 流水线。

## 七、发布物与对外口径

| 项 | 内容 |
|---|---|
| 发布物 | `Hdhaidong/pi-kernel` v2.0.0（内核）；业务事实源仓随附（本仓，`publish-to-github.ps1` 就绪） |
| 对外口径 | 「Adventure Retail agent（PI DUA 版）：内核 v2.0.0 基于 upstream pi 1.3.0；12 个已可运行 skill（DSH 实测）；PI 冒烟待登记（alpha）；Target+ 邀请制，未获邀只产出预研包」 |
| 红线 | 不说「已上线」；不报 282/133/20 混算；每条事实带来源+核验日期；UNVERIFIED 显式标注 |
| 未决项 | ① magpie 代理未运行（模型通道+DSH 搜索同源阻塞）② 2 个 0 字节扩展待删 ③ pi-kernel 匿名不可核（转公开或贴 release 正文存档）④ PI 冒烟未跑 |

---
*本文件由 Adventure Retail agent（DSH 会话）于 2026-12-13 生成；所有 ✅ 均有当日实测/实抓证据，⬜/⚠️ 均如实标注。*
