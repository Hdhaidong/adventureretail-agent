# adventure-retail-agent · Adventure Retail Agent（三底座产品线标准仓）

Adventure Retail Agent —— **Adventure Retail 品牌统一归口的跨境运营 Agent 产品线，三个技术底座**（DSH 客户端 / PI mono / Qoder Cloud Agents）。本仓 = 产品线标准仓（三底座坐标与归口）+ **Qoder 底座代码宿主**（adventure-retail 工作台，多租户 Web）。

- **对标基准（2026-10-08 定稿）**：稳卖学堂（wenmai）为调研对象，其业务模式与能力全部以 Adventure Retail 实现——wenmai 家族项目为对标调研成果，产品化实现统一落在 Adventure Retail 品牌线。
- **立项日期**：2026-10-07 · SDLC 阶段：P2 设计（P0/P1 门禁通过）
- **流程档案**：portfolio-pm 仓 `adventure-retail-agent` 分支（PROJECT.yaml / 00-REQ / SOW / TASKS / PROGRESS / ISSUES，按统一 SDLC 管理）

## 三底座坐标（2026-10-07 盘点 · 2026-10-08 增补 wayfair flavor · 2026-10-09 技术栈定版）

| # | 底座 | 形态 | 技术栈 | 载体 | 状态 |
|---|------|------|--------|------|------|
| 1 | **DSH 底座**（adventure-retail 版 DeepSeek Harness） | Electron 桌面客户端（能力以 flavor 插件随安装包下发） | **DSH 0.2.1**（官方 deepseek-harness 0.2.1-alpha.1 基座 flow 合入私有线，分支 `adventure-retail-0.2.1`，2026-10-09 合并提交 8d0d5178e3；Electron 44 + Node 22 + pnpm 11） | 基座宿主仓 [Hdhaidong/adventure-retail-client](https://github.com/Hdhaidong/adventure-retail-client)（main = adventure-retail 客户端 1.0.0；基座本地 `D:/dsh-build/deepseek-harness-new`，upstream deepseek-ai/deepseek-harness）；派生 flavor：target-ops-client / lowes-ops-client / homedepot-ops-workbench / wayfair-ops-client（2026-10-08 立项，「学习+运营」一体）/ adventure-headhunt（2026-10-10 立项，跨境猎头 flavor · 首个业务域 flavor）/ adventure-expo（2026-10-11 立项，跨境展会 flavor · 情报+撮合，第 2 个业务域 flavor） | ✅ 已有（1.0.0 发布；底座 0.2.1 合并完成待升版） |
| 2 | **PI mono 底座**（pi-kernel 内嵌） | pi-kernel 内核 + 插件（内嵌于 adventure-retail-client / tg-coach / wenmai-learn-wayfair 客户端） | **pi-kernel 0.9.0**（Target/CRM/Retail 插件，P6 运维） | [Hdhaidong/pi-kernel](https://github.com/Hdhaidong/pi-kernel) | ✅ 已有（0.9.0 发布） |
| 3 | **Qoder work agent 底座**（Qoder Cloud Agents） | 多租户 Web 工作台 + 云端 agent 会话 | **Qoder Cloud Agents**（Node 22 + node:sqlite + Cloudflare Workers 兼容架构，照 tqw 母版 137 项回归） | **本仓**（adventure-retail 工作台） | 🆕 本仓新建（P2 设计） |

## 域名坐标（adventureretail.com 子域登记 · 2026-10-09）

**标准仓单独域名：`agent.adventureretail.com`**（Adventure Retail Agent 产品线门户域，本标准仓归口）。

| 子域 | 用途 | 归属 |
|------|------|------|
| `agent.adventureretail.com` | **Agent 产品线门户域（本标准仓单独域名）** | adventure-retail-agent 标准仓 |
| `api.adventureretail.com` | 平台后端 API | adventure-platform |
| `app.adventureretail.com` / `portal.adventureretail.com` | 平台应用 / 门户 | adventure-platform |
| `data.adventureretail.com` | store-data 数据平台（桌面预设分域） | DSH 底座（ops 线） |
| `download.adventureretail.com` | 客户端安装包下载分发 | DSH 底座 |
| `talent.adventureretail.com` | 跨境猎头 flavor 门户域（adventure-headhunt 官网/人才门户） | DSH 底座（猎头 flavor，2026-10-10 登记） |
| `expo.adventureretail.com` | 跨境展会 flavor 门户域（adventure-expo 官网/展会门户） | DSH 底座（展会 flavor，2026-10-11 登记） |
| `answers.adventureretail.com` | 多平台运营答疑 Agent 门户域（adventure-answers：前 20 电商平台答疑 + 企业微信群对接） | PI 1.0 底座（2026-10-16 登记） |
| `gitlab.adventureretail.com` | 自托管代码托管（私有源码） | 基础设施 |
| `harness-test.adventureretail.com` | DSH 底座测试环境 | DSH 底座 |
| `{slug}.adventureretail.com`（泛域名） | Qoder 底座多租户工作台子域 | Qoder 底座（M1 规划） |

## Qoder 底座 · adventure-retail 工作台（本仓主开发内容）

- 多租户 Web 工作台：客户注册审核 → 独立库 + `{slug}.adventureretail.com` 子域名；三级权限（L1 只读 / L2 操作 / L3 管理）；**审批门 fail-closed**（全部写操作人工批准，审批服务不可用即拒绝）；价格红线（降幅 >20% 显式确认）
- Agent 会话 = Qoder Cloud Agents（云端版本，用户 2026-10-07 澄清）；店铺运营能力（六实体 / KPI 门页 / 健康分 / 异常扫描 / 简报周报 / Listing / 广告 / 趋势 / 数据包）
- 域层 = **通用跨平台**（美国 11 平台预设体系，对齐 DSH flavor preset 已落地的平台矩阵），非单一垂类

## 目录结构（随 M1 开发填充）

```
BUILDS.md           # 建设号登记簿（源头→底座→分支全链路里程碑，B### 递增）
BRANCHES.md         # 分支体系文档（三底座产品线分支拓扑全景与归口规则）
ROADMAP.md          # 品牌客户端·三路线底座进度任务册（三路线×底座×任务×状态×发布优先级）
docs/               # 设计与部署文档
server/             # 多租户平台服务（规划，照 tqw）
worker/             # 业务与 Agent 会话层（规划）
templates/          # 前端 SPA（规划）
scripts/            # 种子与冒烟脚本（规划）
```

## 边界与约束（用户既定）

- 源码必须**私有**；数据源对客户端隐藏；客户端使用自己的模型凭证。
- 品牌：Adventure Retail（客户端品牌统一，用户品牌规范）；平台域名 adventureretail.com。
- 写操作必须人工审批（fail-closed），长期约束；价格降幅 >20% 须显式确认（价格红线）。
- **明确不做 BI 功能**；Qoder Cloud Agents 仅用于 Qoder 底座（云端版），DSH / PI mono 底座不用云端版。

## 联系

haidong.zhou@outlook.com

