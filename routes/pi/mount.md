# PI 路线适配层 · marketplace-ops

**日期**：2026-12-12　**状态：未实测**（如实标注——PI 侧扩展机制尚未验证，见 routes.md 台账）

## 现状

- 事实源（`skills/marketplace-ops/`）平台无关，PI 侧**不复制业务逻辑**，只做挂载适配。
- PI（上游 `earendil-works/pi`，MIT，TypeScript）的扩展机制与 DSH 的 `skills/` 目录约定**不同且未核实**——本文件先钉住内容契约，机制待验证后回填。

## 内容契约（两路线共用，唯一差异在挂载方式）

1. 入口文件：事实源 `skills/marketplace-ops/SKILL.md`（frontmatter name/description 与 DSH 挂载版一致）。
2. 引用一律**绝对路径**（DSH 侧已踩过相对路径按 base directory 解析的坑，PI 侧默认同风险）。
3. 渠道模块、职能模块、样例的位置固定在事实源目录下，PI 侧适配层不得重排。

## 待验证清单（PI 机制回填处）

- [x] PI 如何注册可调用 skill/prompt pack（配置文件位置与格式）——**2026-12-13 已核**：Agent Skills 规范，含 SKILL.md 的目录递归发现；项目级 `.pi/skills/` 或 `.agents/skills/`，用户级 `~/.agents/skills/`；可打包 Pi package（npm/git）分发。证据：上游 `packages/coding-agent/docs/skills.md`（GitHub blob 核读）。
- [x] PI 会话内如何按名加载——**2026-12-13 已核**：`/skill:name` 强制加载（参数追加为用户请求），description 匹配时模型自动加载，`/reload` 热刷新；证据同上。
- [x] 审批门（红线要求的"账号操作人工执行"在 PI 侧如何落地）——**2026-12-13 已核**：PI 无内置权限系统，落地为 skill 正文红线（L1）+ 项目信任审查（L2）+ 容器化三模式 Gondolin/Docker/OpenShell（L3）；证据：上游 README「Permissions & Containerization」。
- [ ] **本机实测**：PI 安装于 `C:\Users\HD\.pi\agent\bin\pi.ps1`；首个适配包 target-ops 的加载实测步骤与登记见 `target-ops.md`——验证通过后在本文件与 routes.md 台账同步登记。

## 与 claude-code 路线的关系

上游 license 为 null（routes.md 风险表），**商用前不启动**适配——此处仅占位声明。
