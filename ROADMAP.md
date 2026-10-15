# 品牌客户端 · 三路线底座进度任务册 v2（2026-10-15）

> 口径来源：adventure-retail-agent 标准仓 README/BRANCHES（main @ 60ed8f4）+ portfolio-pm main 看板（@ 827dee7）+ 用户 2026-10-15 技术底座定稿。
> 本册用途：三路线 × 底座 × 任务 × 状态 × 发布优先级一页总览，随里程碑滚动修订（v2、v3…带日期，不覆盖旧版）。
> 归口：adventure-retail-agent 标准仓（与 BUILDS.md / BRANCHES.md 配套，main 为唯一事实源）。

## 0. 总纲（用户既定）

- **三底座**：① DSH 底座（DeepSeek Harness 官方最新客户端开源源码品牌化，0.2.1-alpha.1 基座，标准仓已归档）② PI mono 底座（pi 1.0 = pi code + PI WebUI 归并，pi-kernel 内核）③ Qoder Cloud Agents 底座（云端多租户 Web 工作台）。
- **发布优先级**：每个版本优先发布 **DSH 版本**，其次 **wenmai-research**（研究层）→ **PI code** → **PI WebUI**。
- **品牌**：全线统一 Adventure Retail（adventureretail.com）；2026-10-15 完成 insightmarketplac-client → adventure-retail-client 品牌收口（仓名/描述/README/标准仓引用/portfolio-pm 分支五处同步，治理档案旧名引用随后续 registry 勘误版统一收口）。
- **竞品调研基线（2026-10-15 用户定）**：每个产品化项目完成 50 个竞品调研数据（竞品清单 → 逐家调研记录 → 汇总数据表），归档各 PM 分支 TASKS（U-1），作为能力对齐与 P2 设计输入。
- **红线**：源码私有；数据源对客户端隐藏；客户端使用自己的模型凭证；写操作人工审批（fail-closed）；不做 BI。

## 1. DSH 底座线（第一发布优先级）

**载体**：基座宿主仓 [Hdhaidong/adventure-retail-client](https://github.com/Hdhaidong/adventure-retail-client)（main = AR 客户端 1.0.0；基座本地 `D:/dsh-build/deepseek-harness-new`，分支 `adventure-retail-0.2.1` flow 合并线，合并提交 8d0d5178e3）。

| # | 任务 | 载体 / 分支 | 状态 | 下一步 |
|---|------|------------|------|--------|
| D1 | R1-1 0.2.1 底座收口 | adventure-retail-client `adventure-retail-0.2.1` / `ar-0.2.1` | 🟡 移植线六提交 + lockfile 基线 945b2a0340 + 三门验证全绿 + 双分支推送完成（2026-10-12） | run13 标准件出包 → 五项冒烟 → 正式 tag（v2-20261009 已存在指向 c990a087e3） |
| D2 | R1-W Wayfair 资讯版 | wayfair-ops-client | 🟡 第一发布优先级（settings 接缝移植前置） | 待 D1 出包后启动 |
| D3 | flavor 派生 · target-ops-client（母版） | adventure-retail-client `target-ops-client` 分支 | ✅ 母版范本 | —（各 flavor 照此派生） |
| D4 | flavor 派生 · wayfair-ops-client（学习+运营一体） | Hdhaidong/wayfair-ops-client | 🟡 P2 设计；M1 学习内容落库 ✅（18 条目/FAQ 10/题库 42，337 项校验全通过） | M2 DSH 派生与品牌适配（T11–T14，照母版）→ M3 运营能力对齐 |
| D5 | flavor 派生 · lowes-ops-client | Hdhaidong/lowes-ops-client | 🟡 P2 设计（T1 PI mono 架构作废，T1b DSH 重写定稿） | T1b 01-DESIGN v2 重写 → T3 审批门控设计 |
| D6 | flavor 派生 · homedepot-ops-workbench | Hdhaidong/homedepot-ops-workbench | 🟡 P2 设计（flavor 首版已落库基座宿主 master @ 9f4c69b43e，2026-10-15） | 01-DESIGN 草案评审 → P3 M1 客户端派生批 |
| D7 | flavor 派生 · adventure-headhunt（猎头 · 业务域 1） | 待建（M1 派生） | 📋 P0 需求；门户域 talent.adventureretail.com 已登记 | M1 DSH 派生（**ISS-1 安装包名/App ID 待用户拍板**）→ M2 猎头能力对齐 |
| D8 | flavor 派生 · adventure-expo（展会 · 业务域 2） | 待建（M1 派生） | 📋 P0 需求；门户域 expo.adventureretail.com 已登记 | M1 DSH 派生（**ISS-1 安装包名/App ID 待用户拍板**） |
| D9 | adventure-retail-crm-client（品牌客户管理 CRM） | Hdhaidong/adventure-retail-crm-client | 🔴 远端仓已建，265MB 历史分块推送中 | 推送收口 → main 落库登记 |
| D10 | coach 家族 M1 三学员端 DSH 派生 | coach-family（归口 adventure-retail-agent） | 🟡 P1 规格完成（2026-10-08 路线转型 DSH 派生） | M1-1 etsy-coach-client 派生 → costco → influencer |

## 2. PI mono 底座线（pi 1.0）

**底座**：pi-kernel 0.9.0（内核 + Target/CRM/Retail 插件，P6 运维，测试清偿 139/139）。

| # | 任务 | 载体 / 分支 | 状态 | 下一步 |
|---|------|------------|------|--------|
| P1 | pi-kernel 运维迭代 | Hdhaidong/pi-kernel | 🟢 P6 运维 | target.connect 联调 |
| P2 | R1-2 PI mono 派生 | pi-kernel + adventure-retail-client | 📋 依赖 D1（R1-1 收口） | R1-1 完成后启动 |
| P3 | adventure-retail-client PI 线 M2/M3 | adventure-retail-client `main` | 🟢 1.0.0 已发布（P6 运维） | M2 文案修正（技能清单=11）+ Web 文件夹功能 → M3 测试挂载 npm test |
| P4 | adventure-affiliate（种草×联盟×红人经纪） | 待建（M0 T-1） | 🟡 P1 规格（三向匹配 + 5 渠道，YooFinds 第 5 渠道） | M0 T-1 源码仓创建 + pi-mono v1.1.0 脚手架（ISS-1..4 待拍板） |
| P5 | target-coach-client（学习教练范本） | Hdhaidong/target-coach-client | 🟢 1.0.0 已发布 | 测试挂载 npm test |
| P6 | PI 底座升级 follow PI 1.0（pi-kernel 0.9.0 → PI 1.0 迁移评估与升级） | Hdhaidong/pi-kernel | 📋 规划 | 评估 PI 1.0 差异 → 升级窗口排期（不阻塞在营 P6 运维） |
| P7 | adventure-answers（多平台运营答疑 Agent · 企微群运营答疑，**品牌底座后第一个产品化项目**） | 待建（**PI 1.0 底座** · 关联 adventure-retail-crm 客户资产） | 📋 P0 立项（2026-10-16） | M0 公用框架 + 平台预设体系设计 → M1 首批 7 平台答疑 agent（Mirakl / Lowe's / Wayfair / Walmart / 美客多 / Bol / ManoMano）→ M2 企业微信群对接 → 扩展至前 20 平台 |

## 3. Qoder Cloud Agents 底座线（云端版）

**载体**：标准仓 Hdhaidong/adventure-retail-agent 本仓开发（adventure-retail 多租户工作台，照 tqw 母版 137 项回归）。

| # | 任务 | 载体 / 分支 | 状态 | 下一步 |
|---|------|------------|------|--------|
| Q1 | target-qoder-workbench（tqw 架构母版） | portfolio-pm `target-qoder-workbench` | 🟡 P4 测试（v0.2.0 收口：前端 SPA 入库 + 137 项回归全绿） | **M2.14-3 ECS 生产部署（🔴 等用户凭据，唯一发布阻塞）** → M2.14-4 US 发布验收 → P5 发布 |
| Q2 | M1 Qoder 平台批（adventure-retail 工作台） | 标准仓 `server/worker/templates` | 📋 P2 设计（R1-3 Qoder Web 依赖 M1–M4） | 照 tqw 架构启动 M1 |
| Q3 | 多租户子域 `{slug}.adventureretail.com` | 泛域名登记 | 📋 M1 规划 | 随 Q2 落地 |

## 4. 研究层（wenmai 系 · 第二发布优先级位）

wenmai = 调研对象，能力全部以 Adventure Retail 品牌实现；研究层仓保留在 E1 调研线，产品化时经品牌域名仓建分支，不直接在调研仓迭代。

| # | 任务 | 载体 | 状态 | 下一步 |
|---|------|------|------|--------|
| R1 | wenmai-agent（dsh 母体调研） | Hdhaidong/wenmai-agent | 🟢 1.0.0 P6 运维 | 插件测试挂载 |
| R2 | wenmai-learn-wayfair（学习调研） | Hdhaidong/wenmai-learn-wayfair | 🟢 1.0.0 已发布（npm test 已挂） | M3 运营版实现载体 = wayfair-ops-client（见 D4） |
| R3 | ezinq-study（B2B list 管理 + 价格监视调研） | portfolio-pm `ezinq-study` 分支 | 🟡 P0 调研（基线捕获 + 印度赛道五家初筛） | M2 能力矩阵细化 → M3 赛道深挖 → M4 报告 + adventure-platform 能力建议 |

## 5. 阻塞与依赖一览

| 阻塞项 | 影响 | 待 |
|--------|------|-----|
| ECS 生产部署用户凭据 | Q1（tqw P5 发布唯一阻塞） | 用户提供凭据 |
| ISS-1 安装包名 / App ID 拍板 | D7 headhunt、D8 expo 的 M1 派生 | 用户拍板 |
| ISS-1..4（affiliate 脚手架四项） | P4 M0 T-1 | 用户拍板 |
| D1 R1-1 run13 出包 | D2 R1-W、P2 R1-2 下游启动 | 执行出包 + 冒烟 + tag |
| D9 crm-client 265MB 推送 | 仓内容可用性 | 分块推送收口 |

## 6. 版本节奏（既定）

每个版本发布顺序：**DSH 版本先行** → wenmai-research（研究层）→ PI code → PI WebUI（PI 两线已归并 pi 1.0 底座）。