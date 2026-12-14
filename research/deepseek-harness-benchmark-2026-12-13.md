# 方法对标 · DeepSeek Harness (DSH) × Adventure Retail agent 内核（PI DUA）

**日期**：2026-12-13　**对标性质**：运行时内核 vs 内核（双方均 MIT、均实测级证据）
**特殊地位**：本对照由运行在 DSH 上的 agent 产出——DSH 侧全部为当日实测行为，非文档转述。

## 一、对照表（8 维）

| 维度 | DSH | AR 内核（PI DUA） | 判定 |
|---|---|---|---|
| 权限系统 | 原生：文件沙箱分级 + 审批弹窗 + 策略拒绝（当日实测：.dsh 写入、D 盘桌面写入两次触发） | 无内置 → 启动器白名单 + AGENTS.md 写边界 + 容器化可选 | DSH 强 |
| 多智能体 | 原生 subagent / send_message / list_agents（当日会话在用） | durable 任务图（脚手架+keyless 自检，未端到端） | DSH 强 |
| 目标/定时/后台 | 原生 goal / schedule / jobs | durable signals（当日开发，keyless 自检通过：定时→精确触发→干净退出） | DSH 原生 vs PI 自建 |
| 技能生态 | Agent Skills 规范 | 同一规范（三侧同源哈希实测） | 平手（双路线同源根基） |
| 模型通道 | 绑定 DeepSeek 服务端（当日 Target 回填被其配置错误阻塞） | 多 provider（pi-ai 统一 API） | PI 强 |
| 面板 | Web GUI（:12301） | 原生 WinForms + 会话日志推送（自建） | 各有形态 |
| 发布治理 | AppImage alpha 未签名 | pi-kernel v2.1.0 已发布 + SHA256 + 签名钩子 | AR 略强（当日补齐） |
| 上游漂移 | fork behind 1925 commits | fork behind 较少 | PI 贴上游 |

## 二、战略结论

1. **双路线对冲正确**：DSH 治理件原生齐全但绑模型通道；PI 内核 provider 无关 + durable 持久层但治理件自建。
2. **今天在 PI 上开发的 Swarm/cron/多租户 = 把 DSH 原生能力在 PI 重建**——重建成本即双路线的真实对齐成本（本日实测：约一个会话的工作量）。
3. **模式④终局**：短期 DSH 原生 subagent（DSH 线交付）；长期 durable 任务图（PI 线交付）。
4. AR 内核的差异化 = 业务技能包体系（DSH/PI 都是空壳运行时）+ 数据纪律 + 本地数据主权。

## 三、纪律声明

- DSH 侧证据全部来自本会话当日实测行为（沙箱拦截、审批、目录刷新、技能加载）。
- 上游 commit 差异数引自 routes.md（2026-10-23 核实），未当日复核——引用时保留原核验日期。
