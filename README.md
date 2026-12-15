# Adventure Retail agent · 业务事实源 Monorepo（挂载到 pi-kernel）

**分层架构（2026-12-13 定版）**：
- **内核层 = Adventure Retail agent**（发布物 `Hdhaidong/pi-kernel` v2.0.0）：**不带业务**——
  agent 本体（AGENTS.md 人设/双引擎/红线/技能加载机制）+ 启动器。对应说明书「通用运行时」。
- **业务层 = 本仓**（adventure-retail monorepo）：技能事实源（target-ops、marketplace-ops…）、
  渠道数据、供应商演练包。对应说明书「企业定制基线」，通过 `.pi/skills/` 挂载进内核。
- **命名规则**：产品名 = Adventure Retail agent（指内核 + 所挂业务包的整体交付）；
  仓/包名 = pi-kernel（内核）、adventure-retail（业务事实源）。
**创建**：2026-12-12　**状态**：工作区落点（本仓为业务唯一事实源；DSH 已实测，PI 装配完成）
**依据**：`routes.md` 第四节的收敛结构建议——skills 进仓库、不进手装目录；routes/ 只放适配差异。
**权威架构文档**：[`ARCHITECTURE.md`](ARCHITECTURE.md)（技术架构 / 内部架构 / 版本矩阵 / 技术路线，随发布物版本走）。

## 技术路线（PI DUA 版，2026-12-13 核验）

| 层 | 选型 | 核验状态 |
|---|---|---|
| 运行时底座 | `earendil-works/pi`（MIT，TypeScript），本机 PI 1.3.0 托管安装 | ✅ 实机（`C:\Users\HD\.pi\agent` → D 盘迁移目录） |
| 扩展机制 | Agent Skills 规范：`SKILL.md` + frontmatter，项目级 `.pi/skills/` 递归发现；`/skill:名字` 强制加载 | ✅ 上游 skills.md 文档核读 |
| agent 本体 | `AGENTS.md`（PI 项目级指令 = 人设 / 双引擎 / 红线 / 技能索引） | ✅ 本仓根目录 |
| 双引擎 | L1 只读（`-t read`，thinking low，no-session）｜L2 物料落盘（`-t read,edit,write`，thinking high，会话持久化）；两引擎**禁 bash** | ✅ 启动器 `routes/pi/dua-launchers.ps1` |
| 模型通道 | magpie 本地代理 `127.0.0.1:3425`（默认 provider；模型按引擎可覆盖 `AR_L1_MODEL`/`AR_L2_MODEL`） | ⚠️ 代理未运行时 PI 报 No API key（启动前置） |
| 事实源同源 | `skills/`（平台无关）⇄ DSH 挂载 `.dsh\skills\` ⇄ PI 副本 `.pi/skills/`，哈希一致 | ✅ 三侧同源实测 |
| 权限边界 | PI 无内置权限系统 → 红线双层落地：启动器工具白名单 + AGENTS.md 写边界；企业交付容器化（Gondolin/Docker/OpenShell） | ✅ 上游 README 核读 |
| 对照路线 | **DSH**（DeepSeek Harness）：12 skill 实测可运行 ✅｜**claude-code**：未启动（上游 license null，商用前不启动） | ✅ 台账口径 |

## 引用关系（2026-12-13 实测）

**原则：唯一事实源在 `skills/`；DSH 挂载与 PI 副本都是镜像，改真相后必须镜像同步。**

```
                      ┌─ 唯一口径数字：.dsh\skills\adventure-retail\capability-ledger.md
                      │   （AGENTS.md 与本 README 都引用它，不改写）
AGENTS.md（PI 本体）──┼─ .pi\skills\target-ops\SKILL.md      ← PI 发现位（镜像 2）
                      └─ skills\（其余 skill 的事实源目录）

skills\target-ops\SKILL.md（唯一事实源）─── 三侧同源（哈希 AF74646C…，2026-12-13）：
  ├─ 本仓 skills\target-ops\                ← 真相（改这里）
  ├─ .dsh\skills\target-ops\SKILL.md        ← DSH 挂载（镜像 1，write 工具同步）
  └─ .pi\skills\target-ops\SKILL.md         ← PI 发现位（镜像 2）

SKILL.md 内部引用（全部绝对路径）：
  ├─ skills\marketplace-ops\channels\target.md     ← 渠道事实（2026-12-13 回填）
  ├─ skills\marketplace-ops\SKILL.md + service-modules.md ← 流程与 11 职能
  ├─ muse-product-factory\skills\ecom-ops\_shared\launch-pack-template.md ← 上市包模板
  ├─ skills\target-ops\examples\e2e-preresearch-pack.md   ← 端到端样例
  └─ routes\dsh\mount.md + routes\pi\target-ops.md        ← 挂载适配与验证表

启动器 routes\pi\dua-launchers.ps1 ─→ C:\Users\HD\.pi\agent\bin\pi.ps1（PI 1.3.0）
                                    ─→ 仓库根（AGENTS.md + .pi\skills 项目发现，-a 信任）
发布脚本 publish-to-github.ps1 ─→ 本仓 git（.gitignore 挡 _research/ 内部材料）
```

**同步纪律**：改 `skills\` 下任何文件 → 用 DSH write 工具镜像到 `.dsh\skills\`（shell 复制被沙箱拒，
见 routes\dsh\mount.md）+ 复制到 `.pi\skills\`（在仓库内，直接写）→ 跑 `routes\dsh\sync.ps1` 验哈希。

## 目录

```
adventure-retail/
├─ README.md            ← 本文件
├─ docs/                ← 方案书、决策记录
├─ research/            ← 案头调研（对标、渠道）
├─ skills/              ← 能力唯一事实源（平台无关，业务逻辑只放这里）
└─ routes/              ← 各技术路线适配层（挂载说明、工具名映射；不放业务逻辑）
```

## 规则（继承自 adventure-retail 主索引）

1. 业务逻辑只写 `skills/`；`routes/` 只放适配差异。
2. 对外口径数字仍以 `C:\Users\HD\.dsh\skills\adventure-retail\capability-ledger.md` 为唯一事实源。
3. 每条数据带来源与核验日期；查不到就写「无清单可核对」，不用宣传口径补全。
4. 私仓建立后，本目录整体迁入，`VERSION` 与发布物对齐。

## 业务 agent 底座（单一项目，2026-12-15）

- **三个项目已合并到本仓**：`adventure-retail`（本仓，业务事实源）+ `pi-kernel/`（TS 内核） + `adventure-desktop/`（Electron 壳）；另含 `kernel/`（PI DUA 内核包）。
- 派生指南见 `base/README.md`：其他业务 agent / 品牌 flavor **整个项目复制**后替换 `skills/` 业务内容即可（不带 CRM / 业务视图）。
- 标准仓 v2.4.0 Release 附带 `agent-base-2.0.0.zip`（无业务底座打包 = kernel/ + pi-kernel/ + adventure-desktop/，不含 AR 技能包）与 `adventure-retail-agent-2.4.0.zip`（事实源快照，含合并后的三个项目）。
