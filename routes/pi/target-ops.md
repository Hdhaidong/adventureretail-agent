# PI 路线适配层 · target-ops

**日期**：2026-12-13　**机制核实来源**：上游 `earendil-works/pi` 官方文档（README.md、
`packages/coding-agent/docs/skills.md`，经 GitHub API blob 核读）＋本机实测（PI 安装于
`C:\Users\HD\.pi\agent\bin\pi.ps1`）。**会话内加载实测：未做**（PI 为交互式 TUI，本会话无法
驱动；验证步骤见文末，10 分钟人工可完成）。

## 关键结论（机制层）

1. **PI 与 DSH 同用 Agent Skills 规范**：skill = 含 `SKILL.md` 的目录，frontmatter
   `name` + `description`（≤1024 字符）做路由。事实源 `skills/target-ops/SKILL.md`
   **无需改格式**即可被 PI 加载。
2. **挂载位置**（二选一，均可递归发现）：
   - 项目级：在 PI 工作目录放 `.pi/skills/target-ops/`（上游仓自用此约定）或 `.agents/skills/target-ops/`（规范标准位，向上层目录发现，止于仓库根）；
   - 用户级：`~/.agents/skills/target-ops/`（即 `C:\Users\HD\.agents\skills\`）。
   - 本机 `~/.pi/agent/` 下已有 `extensions/`，无 `skills/`——用户级 PI 专属 skills 目录**未在文档中钉死**，先不采用，用上面两处已文档化的位置。
3. **加载方式**：任务匹配 `description` 时模型自动读全文；强制加载用 `/skill:target-ops`（参数会追加为用户请求）；编辑后 `/reload` 生效。
4. **权限/审批门（红线落点）**：PI **无内置权限系统**（README 原文："does not include a built-in
   permission system… runs with the permissions of the user and process that launched it"）。
   因此「半自动红线」在 PI 侧的落地是**三层**：
   - L1（默认）：skill 正文红线即行为边界——agent 只产出物料，不调用触达 target.com 后台的工具；
   - L2（推荐）：项目 `.agents/skills/` 挂载 + 用户 review skill 内容后再授予项目信任（上游安全提示）；
   - L3（强隔离，获客/企业交付时）：容器化运行——上游给出 Gondolin 扩展 / Plain Docker / OpenShell 三模式（README → Permissions & Containerization）。
5. **分发（后续）**：可打包为 Pi package（npm 或 git）分发，规范见上游 `packages/coding-agent/docs/packages.md`——本包暂不打包，先单仓挂载。

## 挂载步骤（人工执行，10 分钟）

```powershell
# 以项目级为例：在 PI 工作仓库根
New-Item -ItemType Directory -Force -Path .pi\skills\target-ops\examples
# 把事实源两文件复制进去（SKILL.md 原样；引用路径已是绝对路径，无需改写）
Copy-Item C:\Users\HD\adventure-retail\skills\target-ops\SKILL.md .pi\skills\target-ops\
Copy-Item C:\Users\HD\adventure-retail\skills\target-ops\examples\e2e-preresearch-pack.md .pi\skills\target-ops\examples\
```

## 验证清单（回填 mount.md 的待验证项）

| 项 | 状态 | 证据 |
|---|---|---|
| PI 如何注册 skill | ✅ 已核（文档级） | skills.md：含 SKILL.md 的目录递归发现；frontmatter name/description |
| 会话内如何按名加载 | ✅ 已核（文档级） | `/skill:target-ops`；`disable-model-invocation` 可隐藏自动路由 |
| 审批门如何落地 | ✅ 已核（文档级） | 无内置权限系统 → skill 正文红线 + 项目信任 + 容器化三模式（README） |
| **本机实测加载** | ⬜ 待人工 | 启动 `pi` → 看启动诊断无 warning → 输入 `/skill:target-ops` 应载入本文件 → 通过后在下面登记 |
| 本机实测登记 | ⬜ | 日期 / PI 版本 / 结果：______（由执行人回填） |

> 与 marketplace-ops 的 PI 挂载关系：本包**引用** marketplace-ops 事实源（渠道事实/流程），
> 不复制其正文；PI 侧同理只挂 target-ops 一个目录，链路经绝对路径落在事实源。

## 与 claude-code 路线的关系

上游 license 为 null（routes.md 风险表），**商用前不启动**适配——仅占位声明（继承 mount.md）。
