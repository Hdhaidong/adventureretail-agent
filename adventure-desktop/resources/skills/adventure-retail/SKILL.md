---
name: adventure-retail
description: Adventure Retail（嘉兴砥石科技）品牌 Agent 主索引——20 个 agent 角色定义、3 条技术路线（DSH / PI / claude-code）现状、11 个已可运行 skill 的能力台账、PI DUA 桌面版与平台 agent 规格。当用户提到 Adventure Retail、品牌 agent、20 个 agent、DSH 路线、PI 路线、282 或 133 项能力口径时加载本 skill。
---

# Adventure Retail Agent · 主索引

Adventure Retail 是嘉兴砥石科技的商业品牌。本 skill 是它作为**一个 agent** 的可加载载体：
把分散在「20 个 agent 定义 + PI DUA 桌面版（内核 pi-kernel + 业务事实源包）+ 11 个 skill」里的东西收进一个索引，统一对外口径。

**建立日期**：2026-10-23　**版本**：v1.1（2026-12-14 口径校准：唯一数字 12；Target 渠道数据二轮回填）　**状态**：可用（索引层完整；PI DUA 装配完成，冒烟待登记）

---

## 一、读完这份索引你会知道的四件事

1. **能力有多少** —— 只认一个数字：**12 个已可运行 skill**（见 `capability-ledger.md`；含 4 个平台 agent 包：target-ops v0.3 / walmart-ops v0.1 / homedepot-ops v0.1 / wayfair-ops v0.1）
2. **角色有哪些** —— **20 个 agent 角色，11 个已定义并有详情页，9 个 SOON**（见 `roles.md`）
3. **技术路线走到哪** —— DSH 实测 ✅ / **PI DUA 装配完成（内核 pi-kernel v2.0.0 + 双引擎 L1/L2 + 桌面版 + 原生面板 + durable-host 已安装）** / claude-code 未启动（见 `routes.md` 与事实源仓 `routes/pi/dua.md`）
4. **平台 agent 怎么复制** —— 规格基准 `adventure-retail\skills\_platform-agent-spec.md` v1.0（8 模块，差异只在渠道事实层）

---

## 二、读取顺序

| 顺序 | 文件 | 用途 |
|---|---|---|
| 1 | `roles.md` | 20 个角色清单 + 「已定义」≠「已上线」的判断标准 |
| 2 | `routes.md` | 3 条路线台账、各自缺什么、路线级风险 |
| 3 | `capability-ledger.md` | 11 个 skill 的完成度与已知缺口 |
| 4 | 事实源仓 `C:\Users\HD\adventure-retail\` | ARCHITECTURE.md（技术架构/版本/路线）+ skills/ + routes/{dsh,pi}/ |
| 5 | 各 skill 自身 `SKILL.md` | 真正执行任务时，按台账里的名字单独加载 |

**不要**在本 skill 内重写子 skill 的业务逻辑——这里只做索引与路由。

---

## 三、红线（最高优先级，违反即停）

1. **不许说「已上线」**。角色是「已定义并有详情页」；skill 是「已可运行」+ 台账限定词；PI 路线是「装配完成，冒烟待登记（alpha）」。
2. **不许报 282 或 133**。均无清单可核对，与实际的 12 个 skill 冲突。对外只报 **12**（带各包限定词）。
3. **不许把 AppImage 描述为正式版**。`Adventure Retail DSH 桌面客户端 v0.1.6-alpha.3` 是 prerelease + alpha + 未签名；**PI DUA 桌面版同样 alpha（冒烟待登记）**。
4. **不许编造能力**。查不到清单就写「无清单可核对」，不要用宣传口径补全。
5. **不许代表品牌对外接触**。本 skill 只做信息整理与路由，任何触达由人工执行。
6. **平台包专属限定词**：Target+ 邀请制未获邀只产出预研包；Walmart 官方无第三方代招商；HD 费率 UNVERIFIED 禁报价。

---

## 四、执行流程

```
用户问品牌/能力/路线
  → 读 roles.md 定位角色
  → 读 routes.md / routes/pi/dua.md 判断该角色在当前路线上有没有载体
  → 读 capability-ledger.md 给出真实能力边界
  → 若需执行具体任务，按台账里的 skill 名单独加载该 skill
  → 输出时必须区分「已定义 / 有载体 / 可运行」三档
```

---

## 五、已知缺口（2026-12-13 更新）

| 缺口 | 影响 | 状态 |
|---|---|---|
| PI 侧等价 skill 包 | 双路线能力不可见 | **已破冰**：target-ops/walmart-ops/homedepot-ops/wayfair-ops 四包装载（DSH 实测 ✅） |
| 客户端未签名、无 SHA256 公示 | 分发不可信 | 未解（PI DUA 桌面版同样待签名/安装器） |
| 下载页 CTA 指向洞察线私仓（匿名 404） | 真实访客拿不到安装包 | 未解；pi-kernel v2.0.0（owner 口径）待公开可核 |
| `supplier-profile.md` 仍为空占位 | 唯一「真包」卡在 intake | 未解 |
| 能力计数多套口径并存 | 对外说法自相矛盾 | 本索引 + 台账 + 原生面板已统一为 **12**（面板实时校验） |
| PI 冒烟未跑 | PI 侧实测未登记（alpha 限定词挂着） | 0 字节扩展已清（2026-12-14 复核 .pi 无 0 字节文件）；唯一阻塞=模型通道（magpie :3425 本机未监听，实测 2026-12-14） |
| web_search 端点失效 | 调研回填阻塞（Target/Macy's ⬜） | 与 magpie 同端口 3425，同根因 |

---

## 六、本索引的事实来源

- 本机 skill 目录：`C:\Users\HD\.dsh\skills\`（2026-12-14 实测 13 个 skill 目录 = 12 个已可运行 + 本索引载体）
- **标准事实源仓**：`C:\Users\HD\adventure-retail\`（git main，HEAD 6ca7c5e；发布 zip 已实测）
- 产品说明书 v1（2026-09-23，宣传仓 insightmarketplac-agent-repo）
- 宣传仓 `insightmarketplac-agent-repo` 与 `insightmarketplac-promo/research/agents/*.html`
- 路线核查：`C:\Users\HD\audit\_report-agent-routes-2026-10-23.md`
- 品牌核对：`C:\Users\HD\audit\adventure-retail-agent-status-2026-10-23.md`

**事实会过期。** 任何一次要对外说的话，先按上表复核；本索引只保证「写下来的这天是准的」。
