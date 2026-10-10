# BRANCHES.md · 分支体系（三底座产品线分支拓扑全景）

> 标准仓归口的分支体系文档：哪些仓、哪些分支、各自角色、归口规则。
> 与 BUILDS.md（建设号登记簿）配套：本文件管**拓扑**，登记簿管**建设里程碑**。

## 归口规则（用户既定）

1. **portfolio-pm 每条项目一条专属分支，分支名与源码仓一一对应**；家族级聚合分支例外（coach-family / adventure-retail-agent）。
2. **标准仓 main = 产品线坐标唯一事实源**：三底座坐标、flavor 家族、域名表、建设号登记簿均以 main 为准。
3. **DSH flavor 家族 = 基座仓派生**，每 flavor 一个独立私有源码仓（target-ops-client 母版为分支形态）。
4. **源码私有红线**：全部源码仓私有；官方 upstream 只读，私有线经基座仓合入。
5. **PM 档案（任务书/进度/问题清单）与源码分仓**：档案在 portfolio-pm，源码在各私有仓；两仓同分支名互查。

## 一、标准仓（本仓 · Hdhaidong/adventure-retail-agent）

| 分支 | 角色 | 状态 |
|------|------|------|
| `main` | 三底座坐标归口 + 域名表 + 建设号登记簿 + Qoder 底座代码宿主（M1 起） | ✅ 与远端同步 |

## 二、DSH 底座（基座仓 · 本地 D:/dsh-build/deepseek-harness-new）

双远端：`origin` = deepseek-ai/deepseek-harness（官方 upstream，只读）；`insight-client` = Hdhaidong/insightmarketplac-client（私有镜像，remote.pushDefault 指向）。

| 分支 | 角色 | tip | 远端状态 |
|------|------|-----|----------|
| `master` | ops 线（agent-presets 归口 + flavor 预设基线） | 9af3948a0f | ✅ 同步 |
| `adventure-retail` | 0.1.6 域名客户端线（成品基线） | tag `ar-client-0.1.6-alpha.4` | ✅ 同步 |
| `ar-0.2.1` | 官方 0.2.1-alpha.1 移植线（整树移植 + 品牌化） | 976e843ada | 🟡 待推 |
| `adventure-retail-0.2.1` | flow 合并线（graft 接续三方合并，R1-1 标准件基线） | c990a087e3 | 🟡 远端 8d0d5178e3，修复提交待推 |

私有镜像 insightmarketplac-client（Hdhaidong/insightmarketplac-client）分支映射：`main` = PI 教育客户端 1.0.0（兼研究层 HD 调研梯次）/ `adventure-retail` = AR 域名客户端线 / `target-ops-client` = flavor 派生母版范本 / `adventure-retail-0.2.1` / `ar-0.2.1-backup`。

## 三、DSH flavor 家族（客户端派生 · 母版 target-ops-client）

| flavor | 源码仓 | 立项 | 状态 |
|--------|--------|------|------|
| target-ops-client（母版） | insightmarketplac-client `target-ops-client` 分支 | 2026-10-07 前 | ✅ 母版范本 |
| lowes-ops-client | Hdhaidong/lowes-ops-client | 2026-10-07 | ✅ P2 设计，远端同步 |
| homedepot-ops-workbench | Hdhaidong/homedepot-ops-workbench | 2026-10-07 | ✅ P2 设计，远端同步 |
| wayfair-ops-client（学习+运营一体） | Hdhaidong/wayfair-ops-client | 2026-10-08 | ✅ main f4011035 已落库（2026-10-11 分块推送） |
| adventure-headhunt（猎头 · 业务域 flavor 1） | 待建（M1 派生） | 2026-10-10 | 📋 P0 需求；门户域 talent.adventureretail.com |
| adventure-expo（展会 · 业务域 flavor 2） | 待建（M1 派生） | 2026-10-11 | 📋 P0 需求；门户域 expo.adventureretail.com |
| adventure-retail-crm-client（品牌客户管理 CRM） | Hdhaidong/adventure-retail-crm-client | 2026-10-10 | 🔴 远程仓 2026-10-11 创建，265MB 历史分块推送中 |

## 四、PI mono 底座

| 分支 | 角色 | 状态 |
|------|------|------|
| pi-kernel `main`（Hdhaidong/pi-kernel） | 内核 + Target/CRM/Retail 插件（0.9.0，P6 运维） | ✅ 同步 |
| portfolio-pm `pi-ops-client` | R1-2 PI 版客户端代码归口分支（标准仓体系） | ✅ 同步（2026-10-11 推送） |

## 五、Qoder 底座

| 载体 | 角色 | 状态 |
|------|------|------|
| 本仓（标准仓）`server/worker/templates` | adventure-retail 多租户工作台（M1 规划，照 tqw 137 项回归） | 📋 P2 设计 |
| portfolio-pm `target-qoder-workbench` | 架构母版 tqw（多租户 Web 工作台完整代码宿主） | ✅ 同步 |

## 六、PM 档案仓（portfolio-pm · Hdhaidong/portfolio-pm）

**20 条远端分支**（2026-10-11 ls-remote 核实，全部与本地对账同步）：

main（矩阵 #1–#17 + 组合级 ISSUES）· adventure-platform · adventure-retail-agent（本产品线聚合档案）· adventure-retail-crm · adventure-headhunt · adventure-expo · adventure-affiliate · coach-family · dsh-target-ops · ezinq-study · homedepot-ops-workbench · insightmarketplac-client · lowes-ops-client · pi-kernel · pi-ops-client · target-coach-client · target-qoder-workbench · wayfair-ops-client · wenmai-agent · wenmai-learn-wayfair

**研究层分支**（隶属本产品线，affiliation=adventure-retail-agent）：wenmai-agent / wenmai-learn-wayfair / insightmarketplac-client / ezinq-study / adventure-affiliate。

## 分支维护纪律

- 本地有提交必推远端（2026-10-11 全仓推送批 B014 后为常态化纪律）；推送经代理 7897 通道，大仓走分块/检查点协议。
- 基座仓推送前跑 `pnpm run typecheck` 门禁（lefthook pre-push）；环境受限时做等效验证后 LEFTHOOK=0 推送并在档案登记。
- 新 flavor 立项三件套：标准仓 main 坐标行（BRANCHES §三）+ 域名表登记（README）+ portfolio-pm 建分支立档案。
