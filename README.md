# Adventureretail Agent

**原生自研 · 无业务 Agent 底座** —— PI DUA 内核 + TS 内核 + 星轨式面板 + Electron 桌面壳。

本仓 = 标准仓：**只包含无业务的原生自研 agent**（内核 / 模型通道 / 技能挂载 / 双引擎 / durable / 面板 / 桌面壳）。
业务能力不内置 —— 通过技能包注入（`kernel/.pi/skills/` 或桌面 `resources/skills`）。
Adventureretail 的业务技能包单独在私仓 `Hdhaidong/adventureretail-skills`。

## 组成

| 目录 | 内容 | 版本 |
|---|---|---|
| `kernel/` | PI DUA 内核包（AGENTS / README / 启动器 / durable-host / kernel-server / kernel-panel / electron 壳） | kernel 1.3 |
| `pi-kernel/` | TS 内核（durable / cli / plugins / kernel / `panel-next` v1.1 源码 + dist / scripts / test） | v2.1.0 线（`7203e1c`） |
| `adventure-desktop/` | Electron 桌面壳（三区 IA：频道/任务/管理 + 内嵌内核控制台） | v0.7.3 |
| `base/` | 派生指南（其他业务 agent 复制本底座 + 注入技能包 + 品牌化） | base 3.0.0 |
| `AGENTS.md` | 内核版 AGENTS（无业务） | — |
| `VERSION` | 统一版本源 | 3.0.0 |

## 快速开始

```powershell
# TS 内核（控制台 :8901，panel-next v1.1）
cd pi-kernel; npm install; npm run cli

# 面板构建
cd pi-kernel/panel-next; npm install; npm run build

# 桌面客户端（NSIS 安装器；需要同级 ../pi-kernel）
cd adventure-desktop; npm install; npm run dist
```

## 口径与红线

- **无业务**：不带 CRM / 业务视图；business-free kernel；业务能力只经技能包注入。
- 双引擎 L1 只读 / L2 落盘（工具白名单，均禁 bash）；半自动（账号/后台/投放人工执行，不持凭据）。
- 数据纪律：事实带来源 + 核验日期；UNVERIFIED 显式。
- **内部试用版 · 不对外分发**；不签名（无需证书）；仓库保持 private。

## 派生新业务 agent

见 `base/README.md`：整个项目复制 → 替换/注入 `skills/` 业务包 → 品牌化 → 发布。

---

## 3.2.0(2026-12-16):运营取代 Phase 1+2——双平台 API 直连

- Amazon SP-API + Walmart Marketplace API 连接器(六操作/审批升级/LWA+token 缓存);env 诚实降级;面板状态端点
- 产品包:dist/adventureretail-agent-3.2.0.zip
## 3.1.1(2026-12-16):产品包刷新——任务管理 + 渠道可见性 + 执行面

- 任务管理全链:四步向导创建 → 队列表主表(行内**执行/取消**)→ 执行记录;`POST /api/tasks/:id/run|cancel`
- 渠道可见性:`GET /api/channels/:id/messages` 消息读回 + 邮件页「最近消息」区
- 任务执行面接通 agent(真模型环境生效;faux 诚实空跑);面板新投影 /api/providers + /api/model(热切换)
- 产品包:dist/adventureretail-agent-3.1.1.zip(SHA256 269d0c7c…a090e6);一键启动器 AdventureRetailAgent.cmd(端口 8902)

## 3.1.0(2026-12-16):内核四版本 + 面板 v1.2 + 渠道全链

- **pi-kernel v2.5.2**(75/75 套件绿 + typecheck 0):v2.2.0 凭据/文档/产物+真实安装器+控制CLI/SDK+nodeLoader → v2.3.0 原生agent零业务化(20角色迁本仓 skills 线)+print/JSON+真实渠道适配器 → v2.4.0 bash沙箱强制+/model热切换+MCP resources/prompts → v2.5.0 入站编排管线+ADR 0005 → v2.5.2 面板后端投影+CRM清账+webhook入站端点
- **面板 v1.2**:投影四端点(凭据/文档/产物/channels-real)+前端三页+CRM业务路由清账;dist 已构建
- **渠道全链**:Slack/WhatsApp 出站+入站验签+归一+webhook 端点(/webhooks/slack, /webhooks/whatsapp)+入站编排(autoTask opt-in)——配真实凭据即活
- **竞品考据**:实证名单定稿(pi/Codex/OpenWorker/Astravia/Muse/Monid);星轨证据平反(归属 open-astravia,pi-mono vendored);对齐矩阵零红项(docs/upstream-alignment-20261216.md)
- **依赖实测**:pi 系 1.4→1.10 回滚(pi-schema DSL 更换=全工具面重写),迁移清单留 v2.6
- **业务仓**(adventure-retail-skills,163e9d4→a153ac0):20 电商角色+评估契约+类型契约收编

