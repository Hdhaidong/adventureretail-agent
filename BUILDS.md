# BUILDS.md · 建设号登记簿（源头 → 底座 → 分支全链路）

> Adventure Retail Agent 标准仓的建设号登记簿。每一笔建设动作分配唯一建设号（B### 递增，不重号不复用），
> 覆盖**从源头（官方上游）到底座、到分支、到 flavor/产品的全链路**，任何一层的建设成果均可按号追溯。
>
> **登记规则**
> 1. 新建设动作完成即登记；建设号一经分配不改号，作废条目保留并标注。
> 2. 建设号引用回写：portfolio-pm 各项目分支 PROGRESS.md 记录时引用建设号，双向可查。
> 3. 状态口径：✅ 已落库远端 / 🟡 本地完成待推送 / 🔴 进行中 / 🔒 门控待用户拍板。
> 4. 本簿只记产品线级建设里程碑；各 flavor/项目内部日常迭代归各自 PM 分支档案。

## 建设号登记

| 建设号 | 日期 | 层级 | 建设对象 | 源头 → 落点 | 提交 / Tag | 状态 | 验收 |
|--------|------|------|----------|-------------|-----------|------|------|
| B001 | 2026-10-07 | 标准仓 | 标准仓创建（三底座产品线归口 + Qoder 底座宿主） | — → Hdhaidong/adventure-retail-agent main | e51676c | ✅ | README 三底座坐标表 |
| B002 | 2026-10-07 | 标准仓 | PM 聚合分支建档（家族级聚合分支，对齐 coach-family 模式） | — → portfolio-pm/adventure-retail-agent | d083214 基线 | ✅ | SDLC 档案齐套（PROJECT/00-REQ/SOW/01-DESIGN/02-TEST/03-RELEASE/TASKS/ISSUES/PROGRESS） |
| B003 | 2026-10-08 | 战略 | 对标基准定稿：稳卖学堂（wenmai）= 调研对象，业务模式与能力全以 Adventure Retail 实现；研究层三项目隶属登记 | — → 标准仓 main | d9ad495 | ✅ | README 对标基准行 + 三项目 PM 分支 affiliation 字段 |
| B004 | 2026-10-08 | 分支 | Wayfair flavor 坐标增补（DSH 派生第 4 flavor，学习+运营一体） | — → 标准仓 main | 386760b | ✅ | README flavor 家族行 |
| B005 | 2026-10-08 | 底座 | Wayfair 五能力预设落地（info 资讯 / partner 招商 / factory 入驻 / insight-shelf 洞察货架 / learn 学堂） | 基座仓 deepseek-harness-new master（ops 线） | 1f7fc53 + 9f98e32 | ✅ | vitest agent-presets 192/192 + tsc 双面零错 |
| B006 | 2026-10-08 | 底座 | ops 家族下线收口 + audience 部署可见性机制（ops 不对外） | 基座仓 master（ops 线） | d8df8ab | ✅ | 188 文件净删 10988 行；external/internal 双面回归 |
| B007 | 2026-10-09 | 发布 | DSH 0.1.6 线 r12 成品基线锁定（域名客户端版本控制基点） | 基座仓 adventure-retail 分支 | tag `ar-client-0.1.6-alpha.4` | ✅ | run12 六坑全修；PTY 冒烟失败已定位为系统级 ConPTY 兼容问题 |
| B008 | 2026-10-09 | 底座 | DSH 底座 0.2.1 移植线（官方 dsh-v0.2.1-alpha.1 基点；手工三方合并 26 核心文件 + 全树品牌化 4205 文件双清零） | 官方 deepseek-ai/deepseek-harness → 基座仓 `ar-0.2.1` 分支 | 1313b3c399 → df7fef8dfb → 976e843ada | 🟡 待推 | 移植漏项三包补齐 + 品牌清扫回滚修复 |
| B009 | 2026-10-09 | 底座 | 官方 0.2.1 flow 接续合并（graft 接续 + 标准三方合并 2495 处冲突解算；官方后续更新可常规 merge 流入） | 官方 0.2.1-alpha.1 → 基座仓 `adventure-retail-0.2.1` 分支 | 8d0d5178e3（合并）+ c990a087e3（三包恢复） | ✅（c990a087e3 已随 B016 tag 落库远端） | 合并带入官方 15 workflow 文件；双亲 8713e6948d + 5badb15009 |
| B010 | 2026-10-09 | 标准仓 | 标准仓单独域名登记 + 三底座技术栈定版 | — → 标准仓 main | e3f325d | ✅ | `agent.adventureretail.com` + 8 子域归属表 + 技术栈列 |
| B011 | 2026-10-10 | 分支 | 猎头 flavor 坐标（adventure-headhunt，DSH 第 5 flavor · 首个业务域 flavor：跨境人才撮合） | — → 标准仓 main | 394db9d | ✅ | `talent.adventureretail.com` 域名表登记；PM 档案 portfolio-pm/adventure-headhunt |
| B012 | 2026-10-10 | 产品 | CRM 客户端仓建设（adventure-retail-crm-client 立项：基座 adventure-retail-0.2.1@c990a087e3 全量合入 + crm/ 数据层 MODEL-FREEZE v1） | 基座仓 B009 → Hdhaidong/adventure-retail-crm-client 本地 | 62072501（本地 main） | 🔴 推送中 | schema.sql + 验证脚本 16/16 全绿；SDLC 档案 portfolio-pm/adventure-retail-crm |
| B013 | 2026-10-11 | 分支 | 展会 flavor 坐标（adventure-expo，DSH 第 6 flavor · 第 2 个业务域 flavor：展会情报+撮合，五大海外市场+国内展） | — → 标准仓 main | b138545 | ✅ | `expo.adventureretail.com` 域名表登记；PM 档案 portfolio-pm/adventure-expo |
| B014 | 2026-10-11 | 发布 | 全仓推送批（本地 → 远端全量同步）：wayfair-ops-client main f4011035 分块落库 ✅；pm-work:pi-ops-client PM 分支 ✅；adventure-retail-crm-client 远程仓创建 + 265MB 历史分块推送流水线 🔴；基座仓 ar-0.2.1 / adventure-retail-0.2.1 两分支推送 🟡（LEFTHOOK=0 等效验证门） | 各本地仓 → GitHub 私有仓 | — | 🔴 | 分块推送协议：合成块 ≤9MB + 检查点贪心切分，规避代理 60 秒连接上限 |
| B015 | 2026-10-11 | 标准仓 | 建设号登记簿 + 分支体系文档落地（BUILDS.md + BRANCHES.md） | — → 标准仓 main | 本提交 | ✅ | 本簿 + BRANCHES.md 分支拓扑全景 |
| B016 | 2026-10-15 | 发布 | dsh 纯底座 0.2.1 升级点基线固化补标（tag `v2-20261009` @ c990a087e3，对齐 target-coach-client v2 日期版本号模式；B008/B009 移植线收口） | 基座仓 `adventure-retail-0.2.1` 分支 → 远端 | tag `v2-20261009`（annotated） | ✅ | 底座版本基线双线齐全：target-coach-client v2-20260930 + dsh 纯底座 v2-20261009 |
| B017 | 2026-10-15 | 产品 | adventure-retail-data 归档仓建设（list 管理数据服务：agents/catalog/compute/ingest/platforms/preorders/rules + schema + wrangler） | D:\dsh-build\adventure-retail-data → Hdhaidong/adventure-retail-data | 899ab24 | ✅ | 18 文件 3328 行落库远端；.gitignore 排除 node_modules/.wrangler/.dev.vars |
| B018 | 2026-10-15 | 产品 | adventure-retail-platform 归档仓建设（平台侧服务：activation/admin/community/mcp/platforms/store-verify + migrations + wrangler 双配置） | D:\dsh-build\adventure-retail-platform → Hdhaidong/adventure-retail-platform | 06f35f3 | ✅ | 17 文件 2804 行落库远端；与 adventure-platform 主仓 workers/ 无重叠（独立性确认） |
| B019 | 2026-10-15 | 底座 | homedepot flavor 首版入基座仓 master 主线（Home Depot 运营助手：flavor.json + preset.json + 2 插件 + 7 技能包 + win 构建脚本；rebase 到 r12 线 9af3948a0f 之上，冲突 6 处全按远端 Flavor 泛化架构解决，净形态纯 flavor 目录 14 文件） | homedepot 工作区 7a67c2e → rebase → Hdhaidong/insightmarketplac-client master | 9f4c69b4 | ✅ | 远端 master = 9af3948a0f + 9f4c69b4 同位验证；旧形态分支 homedepot-ops-client 保留参照 |
| B020 | 2026-10-15 | 底座 | homedepot flavor 品牌收口（对外品牌 insightmarketplac/稳卖 → Adventure Retail：构建脚本品牌三件套 PRODUCT_NAME=Adventure Retail Home Depot Scout / ARTIFACT_NAME=adventure-retail-HomeDepotScout-Setup / APP_ID=com.adventure-retail.homedepot-scout + 插件协议文案 + 默认智能体名 + AGENTS 身份口径；api.insightmarketplac.com 后端域名与 mcp__insightmarketplac__* 工具名按规范保留；远端仓库同步改名 adventure-retail-client） | 基座仓 master | d3d0cb8f | ✅ | 对外品牌口径零 insightmarketplac/稳卖残留（保留项仅 API 域名 ×4 + MCP 工具名 ×1）；本地 remote URL 已更新至新仓址并同位验证 |
| B021 | 2026-10-16 | 分支 | adventure-answers 立项（多平台运营答疑 Agent：前 20 电商平台每平台一个写文案+客服帮助答疑 agent，公用一套框架；首批 7 平台 Mirakl / Lowe's / Wayfair / Walmart / 美客多 / Bol / ManoMano；对接企业微信管理群运营答疑；技术底座 = PI 1.0，关联 adventure-retail-crm 客户资产；**品牌底座后第一个产品化项目**） | — → 标准仓 main | 本提交 | ✅ | ROADMAP P7 行 + 域名表 `answers.adventureretail.com` 登记 |
| B022 | 2026-10-16 | 产品 | adventure-answers 内容归档仓建设（首批 7 平台获客文案中英双版：Mirakl / Lowe's / Wayfair / Walmart / 美客多 / Bol / ManoMano + JD Sports 北美换帅调研记录·渠道进驻业务线竞品内容库首条；船长人设口径 = 卖家大会创始人） | D:\dsh-build\adventure-answers → Hdhaidong/adventure-answers | 8e79621 | ✅ | 9 文件 488 行落库远端（README + copy/×7 + research/×1）；远端同位验证通过 |

## 建设号 · 命名与归口备忘

- **层级口径**：标准仓（本仓坐标/登记类）· 战略（定稿类）· 底座（基座仓技术线）· 分支（flavor/分支坐标）· 产品（客户端仓建设）· 发布（出包/推送/上线）。
- **基座仓分支角色**（详见 BRANCHES.md）：`master` = ops 线（agent-presets 归口）/ `adventure-retail` = 0.1.6 域名客户端线 / `ar-0.2.1` = 官方移植线 / `adventure-retail-0.2.1` = flow 合并线（R1-1 标准件基线）。
- **下一批建设号预排**：B023+ 预留给 R1-1 标准件出包（run13 构建验证 + 五项冒烟 + tag）、R1-W Wayfair 资讯版出包、adventure-headhunt / adventure-expo M1 派生建仓、adventure-answers M0 公用框架设计。
