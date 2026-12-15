# Adventure Retail · 三条技术路线

**核实日期**：2026-10-23　**依据**：GitHub `compare` API + 本机目录实测 + 发布物核对

---

## 一、路线台账

| 路线 | 底座 | 自有代码 | 状态 | 关键证据 |
|---|---|---|---|---|
| **DSH**（在开发） | `deepseek-ai/deepseek-harness`（MIT） | 产品代码在**私有仓** | 🚧 alpha 可演示 | fork `Hdhaidong/deepseek-harness` 255,632 KB，ahead 0 / behind **1925**，零 push；本机 `.dsh/` 有 profiles + 7 个 skill；发布物 `Adventure Retail DSH 桌面客户端 v0.1.6-alpha.3`（AppImage 973,867,512 B ≈ 929 MB，prerelease，未签名，sha256 `8caa439c…3246`，已下载 **18** 次） |
| **PI**（在开发） | `earendil-works/pi`（MIT，TypeScript） | 定制位置未确认 | 🚧 已装，定制不可见 | fork `Hdhaidong/pi` 83,040 KB，ahead 0 / behind **84**，3 次 push 全是 "Sync fork"；本机桌面有 `PI.lnk` |
| **claude-code**（未启动） | `anthropics/claude-code` | 无 | ⬜ 未启动 | fork `Hdhaidong/claude-code` 33,234 KB，ahead 0 / behind **11**，零 push；**上游 license 为 null** |

> ⚠️ 重要更正：**不能**由 "fork ahead = 0" 推出 "产品逻辑不在版本控制里"。
> 匿名 GitHub API 只能列出 6 个公开仓（`public_repos: 6`），私有仓一律返回 404，
> 而 404 无法区分「不存在」与「私有」。产品代码在私有仓——这一点以用户口径为准。

---

## 二、路线级风险（比单个漏洞更值得处理）

两条在跑的路线，**产品化逻辑全部在仓库之外**：

- skill 在 `C:\Users\HD\.dsh\skills\`（DSH 专属目录）
- 配置在 `.dsh/profiles/`
- 桌面壳是本地构建的 AppImage

后果：

1. **换机器 = 产品消失**。同事拿到的是上游 `pi` / `deepseek-harness`，不是 Adventure Retail。
2. **无法 review、无法回滚**。产品逻辑没有 git 历史，改坏了没有上一版。
3. **两条路线必然漂移**。DSH 的 skill 目录约定与 PI 的扩展机制不同，同一套能力会长成两个样子。
4. **对外口径分裂**。客户端说 282 skill、站点说 133 技能、本地实际 7 个。

---

## 三、两条路线各自完成到哪

| 维度 | DSH 路线 | PI 路线 |
|---|---|---|
| 底座可用 | ✅ 上游 MIT，可编译 | ✅ 上游 MIT，可编译 |
| 本机可跑 | ✅ `.dsh/profiles/desktop` 存在 | ✅ `PI.lnk` |
| 能力挂载 | ✅ 9 个 skill 已挂，`skill` 工具可调 | 🟡 **首个适配包 target-ops 已建（2026-12-13）**：PI 同用 Agent Skills 规范（上游文档已核），项目级 `.pi/skills/` 或用户级 `~/.agents/skills/` 挂载，`/skill:name` 加载——机制核毕，**本机 `/skill:` 实测待人工**（步骤见 routes/pi/target-ops.md） |
| 分发 | ⚠️ 929 MB / alpha / 未签名 / 下载页 CTA 指向洞察线私仓（匿名 404） | ❌ 未见分发物 |
| 凭据 | ⚠️ 客户端自述"预置账号"（= 凭据进包，P0） | ❓ 未验证 |
| 审批门 | ❓ 手册承诺 Strict 姿态，客户端侧未证 | ❓ 未验证 |

**结论**：DSH 到「能演示」，PI 到「能跑底座」。**双路线尚未真正形成，但已破冰**——2026-12-13
`target-ops` 成为首个双路线同源包（事实源一份，DSH 已实测加载，PI 挂载步骤与机制已核待实测）。

---

## 四、要收敛路线，需要做的四件事

1. **skills 进仓库、不进手装目录**：`.dsh/skills/` 是 DSH 专属路径，等于把产品资产绑在一种底座上。
2. **`routes/*` 只放适配差异**（挂载方式、工具名映射、审批门钩子），不放业务逻辑。
3. **钉住上游版本**：记录 upstream sha。DSH 已 behind 1925 commits，PI behind 84，上游漂移会打断路线。
4. **统一能力计数为单一数字**：本 skill 已统一为 **7**。

推荐的收敛结构：

```
adventure-retail/                ← monorepo（私有）
├─ skills/                       ← 唯一事实源（平台无关）
├─ routes/{dsh,pi,claude-code}/  ← 只放适配层
├─ app/                          ← 桌面壳构建
├─ docs/                         ← 20 个角色定义、路线对比
└─ VERSION                       ← 与发布物对齐
```

---

## 五、待确认（影响路线取舍）

1. **第三条路线是不是 Claude Code？** 上游 `license: null`，商用前必须先解决许可问题。
2. **PI 路线的定制在哪？** 本地目录 / PI 插件 / prompt pack——给出路径即可做同口径完成度核查。
   （2026-12-13 增补：本机安装实测 `C:\Users\HD\.pi\agent\bin\pi.ps1`；上游扩展机制已核——
   项目级 `.pi/skills|extensions|prompts`、用户级 `~/.agents/skills`，无内置权限系统，容器化三模式可选。）
3. **两条路线功能是否要求对齐？** 若对齐，按 DSH 的 7 个 skill 出 PI 侧缺口清单；
   若不对齐（DSH = 客户交付、PI = 内部研发），口径可不同，但对外只报一个数字。
