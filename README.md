# adventure-retail-agent · Adventure Retail Agent（三底座产品线标准仓）

Adventure Retail Agent —— **Adventure Retail 品牌统一归口的跨境运营 Agent 产品线，三个技术底座**（DSH 客户端 / PI mono / Qoder Cloud Agents）。本仓 = 产品线标准仓（三底座坐标与归口）+ **Qoder 底座代码宿主**（adventure-retail 工作台，多租户 Web）。

- **对标基准（2026-10-08 定稿）**：稳卖学堂（wenmai）为调研对象，其业务模式与能力全部以 Adventure Retail 实现——wenmai 家族项目为对标调研成果，产品化实现统一落在 Adventure Retail 品牌线。
- **立项日期**：2026-10-07 · SDLC 阶段：P2 设计（P0/P1 门禁通过）
- **流程档案**：portfolio-pm 仓 `adventure-retail-agent` 分支（PROJECT.yaml / 00-REQ / SOW / TASKS / PROGRESS / ISSUES，按统一 SDLC 管理）

## 三底座坐标（2026-10-07 盘点 · 2026-10-08 增补 wayfair flavor）

| # | 底座 | 形态 | 载体 | 状态 |
|---|------|------|------|------|
| 1 | **DSH 底座**（adventure-retail 版 DeepSeek Harness） | Electron 桌面客户端（能力以 flavor 插件随安装包下发） | 基座宿主仓 [Hdhaidong/insightmarketplac-client](https://github.com/Hdhaidong/insightmarketplac-client)（main = adventure-retail 客户端 1.0.0；基座本地 `D:/dsh-build/deepseek-harness-new`，upstream deepseek-ai/deepseek-harness）；派生 flavor：target-ops-client / lowes-ops-client / homedepot-ops-workbench / wayfair-ops-client（2026-10-08 立项，「学习+运营」一体） | ✅ 已有（1.0.0 发布，迭代中） |
| 2 | **PI mono 底座**（pi-kernel 内嵌） | pi-kernel 内核 + 插件（内嵌于 insightmarketplac-client / tg-coach / wenmai-learn-wayfair 客户端） | [Hdhaidong/pi-kernel](https://github.com/Hdhaidong/pi-kernel)（0.9.0，Target/CRM/Retail 插件，P6 运维） | ✅ 已有（0.9.0 发布） |
| 3 | **Qoder work agent 底座**（Qoder Cloud Agents） | 多租户 Web 工作台 + 云端 agent 会话 | **本仓**（adventure-retail 工作台；架构照 target-qoder-workbench——其 137 项回归已验证） | 🆕 本仓新建（P2 设计） |

## Qoder 底座 · adventure-retail 工作台（本仓主开发内容）

- 多租户 Web 工作台：客户注册审核 → 独立库 + `{slug}.adventureretail.com` 子域名；三级权限（L1 只读 / L2 操作 / L3 管理）；**审批门 fail-closed**（全部写操作人工批准，审批服务不可用即拒绝）；价格红线（降幅 >20% 显式确认）
- Agent 会话 = Qoder Cloud Agents（云端版本，用户 2026-10-07 澄清）；店铺运营能力（六实体 / KPI 门页 / 健康分 / 异常扫描 / 简报周报 / Listing / 广告 / 趋势 / 数据包）
- 域层 = **通用跨平台**（美国 11 平台预设体系，对齐 DSH flavor preset 已落地的平台矩阵），非单一垂类

## 目录结构（随 M1 开发填充）

```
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
