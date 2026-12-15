# Adventureretail Agent

**原生自研 · 无业务 Agent 底座** —— PI DUA 内核 + TS 内核 + 星轨式面板 + Electron 桌面壳。

本仓 = 标准仓：**只包含无业务的原生自研 agent**（内核 / 模型通道 / 技能挂载 / 双引擎 / durable / 面板 / 桌面壳）。
业务能力不内置 —— 通过技能包注入（`kernel/.pi/skills/` 或桌面 `resources/skills`）。
Adventure Retail 的业务技能包单独在私仓 `Hdhaidong/adventureretail-skills`。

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
