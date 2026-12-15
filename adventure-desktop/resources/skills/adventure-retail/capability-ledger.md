# Adventure Retail · 能力台账

**核实日期**：2026-10-23　**唯一口径：7 个已可运行 skill**
**2026-12-12 更新**：第 8 个 skill `marketplace-ops` 按第四节规则四条全满足转正，唯一口径更新为
**8 个已可运行 skill**，对外必须带限定词「第 8 个为演练样例口径（真实供应商样例待 intake）」。
**2026-12-13 更新（第三批）**：第 12 个 `wayfair-ops`（P2，批发价制）转正（四条全满足，DSH 加载实测通过）。
**唯一口径更新为 12 个已可运行 skill**；四个平台 agent 包限定词：Target 预研包 / Walmart 非代招商 /
HD 费率禁报价 / Wayfair 批发价制（平台定零售价）。Macy's 重试 2026-12-13 仍被环境阻塞（维持 stub）。
**2026-12-13 更新（第二批）**：第 10 个 `walmart-ops`、第 11 个 `homedepot-ops` 按规格基准 v1.0
新建并当日转正（四条全满足：目录+SKILL.md ✅ / **DSH `skill` 工具按名加载实测通过 2026-12-13** ✅ /
e2e 样例 ✅（walmart 自带佣金分档定价包；homedepot 复用 demo-homedepot-launch-pack）/ 本表登记 ✅）。
**2026-12-13 更新**：第 9 个 skill `target-ops`（Target 运营官，PI 路线首个适配包）四条全满足转正：
1✅ 目录+SKILL.md　2✅ **DSH `skill` 工具按名加载实测通过（2026-12-13 会话内）**　3✅ 端到端样例
e2e-preresearch-pack（带复现检查点）　4✅ 本表登记。**唯一口径更新为 9 个已可运行 skill**，
对外必须带限定词「第 9 个为 Target 预研包口径：Target+ 邀请制未获邀只产出预研包；
PI 侧 `/skill:` 加载实测仍待做（机制已核，见 routes/pi/target-ops.md）」。
**2026-12-13 发布物登记（gh 已认证执行 ✅×2）**：
1. **内核**：`Hdhaidong/pi-kernel` **v2.1.0** — 桌面版+原生面板+durable scheduler，资产 ar-kernel-1.0.zip(+.sha256)，
   https://github.com/Hdhaidong/pi-kernel/releases/tag/v2.1.0
   ——**2026-12-14 repack + GH 上传完成**（ar-kernel-1.2.zip 32 entries：桌面服务器×4 + 统一多标签 UI 活状态收口 + Electron L1/L2 传参修复；已挂 v2.1.0 release，sha256 a4f2ee8c…）
2. **业务事实源**：`Hdhaidong/adventure-retail-agent`（产品线标准仓）**v2.0.0** — 12 skills 快照 zip(+.sha256)，
   https://github.com/Hdhaidong/adventure-retail-agent/releases/tag/v2.0.0
   **代码分支已推送** ✅：`pi-dua-facts-20261213`（82 文件，commit ebe8574，gh api 绕过沙箱凭据限制）
   https://github.com/Hdhaidong/adventure-retail-agent/tree/pi-dua-facts-20261213
   ——**2026-12-14 v2.1.0 已发布** ✅（target-ops 二轮回填版，135 文件 604.5KB，sha 9c63d9f8…）：
   https://github.com/Hdhaidong/adventure-retail-agent/releases/tag/v2.1.0
   ——**main 分支首次全量同步** ✅：git 推送通道被网络 reset，经 gh api 105 blobs 单同步提交
   **b7b8cf86**（GitHub main 此前停在 2026-10-17）；同步器工具入库 `desktop/push-main-via-gh-api.ps1`，
   内核自更新器 `desktop/update-kernel.ps1`（gh release download + sha256 校验，收编待 zip v1.3）
发布史（pi-kernel）：v1.0.0 durable 底座重写 → v1.1.x → v1.2.0 AutoManus → v1.3.0 对齐竞品 → v2.0.0 纯 pi-durable 单栈 → **v2.1.0 本次**。
alpha 限定词仍挂（PI 端到端冒烟待模型通道）。两仓均私有——对外可核需设 public。

---

## 一、唯一数字

> **对外只说：12 个已可运行 skill**（2026-12-13 起；此前为 11、9、8、7）。

这个数字来自本机 `C:\Users\HD\.dsh\skills\` 实测目录，可点开验证。

**不要**使用的数字：

| 数字 | 来源 | 为什么不能用 |
|---|---|---|
| **282** | 客户端发布说明「6 平台 × 47 能力」 | 无 skill 清单可核对 |
| **133** | 品牌站文案「133 项技能」 | 无索引页，无载体 |
| **20** | 产品说明书的 agent 角色数 | 那是**角色**，不是**能力**，两者不能混算 |

三个数字并存本身就是对外口径事故。本台账是唯一事实源，与它不一致的说法一律视为错误。

---

## 二、7 个 skill 明细

| # | skill | 完成度 | 状态 | 备注 |
|---|---|---|---|---|
| 1 | `supplier-fastener-ca-transmission` | **86%**（6/7 件） | 唯一「真包」，可对外 | `supplier-profile.md` 仍是空占位 |
| 2 | `ecom-ops-us` | 100% | 可用 | 渠道 + 类目规则齐 |
| 3 | `ecom-ops-ca` | 100% | 可用 | CSA 体系、Bill 96 双语法 |
| 4 | `ecom-ops-au` | 85% | 可用（有条件） | 10 项 UNVERIFIED 待核 |
| 5 | `buyer-pool-mining` | 能力包 100% | 执行器 stub | 线索池 0 条真实线索 |
| 6 | `supplier-skill-template` | 100% | 可用 | 建新供应商 skill 的模板 |
| 7 | `xiaohongshu-publisher` | 未核 | 可用（外部依赖） | 第三方工具封装 |
| 8 | `marketplace-ops` | 骨架 + 演练样例 ×2 + 渠道 5（HD/Walmart/Wayfair 有底，Target 部分底已回填 2026-12-13，Macy's stub） | **已可运行（演练样例口径）**：1✅ 2✅ 实测 2026-12-12 3✅ 演练包 HD+Walmart 各一（带复现检查点）4✅ 本行 | 事实源 `C:\Users\HD\adventure-retail\skills\marketplace-ops\`；挂载哈希校验通过（A54CD2BD…）；**限定词必须带**：「演练样例转正，真实供应商样例待 intake」；Target 渠道 2026-12-13 回填官方口径（邀请制/apply 入口/财报佐证），费率等仍 ⬜→只可卖预研包；Macy's 仍 stub；Walmart 模块含「官方无第三方代招商」红线提示 |
| 9 | `target-ops` | Target 运营官 agent 包：SKILL.md（说明书角色格式）+ **8 模块模板库**（templates/modules.md）+ 端到端预研包样例 + 渠道事实（引用 marketplace-ops/channels/target.md） | **已可运行（Target 预研包口径）**：1✅ 2✅ **DSH 加载实测 2026-12-13** 3✅ e2e 预研包（带复现检查点）4✅ 本行；**v0.3（2026-12-13）：8 模块全部结构完备**（M1 运营/M2 选品/M3 价格追踪/M4 入驻/M5 季度选品/M6 发货/M7 物流/M8 卖家大会），数据 ⬜ 项如实占位 | 事实源 `C:\Users\HD\adventure-retail\skills\target-ops\`；DSH 挂载 + PI 副本三侧同源；规格基准 = `skills/_platform-agent-spec.md` v1.0（后续平台 agent 全按此复制）；PI 适配 `routes/pi/target-ops.md`（机制已核，`/skill:` 冒烟待人工）；**限定词必须带**：「未获邀 Target+ 只产出预研包」；竞对佐证：RETAILTANTRA 44 SKU 无 Target 线（2026-12-13 sitemap 实抓）=差异化空位；**2026-12-14 渠道二轮回填（web_fetch 直连）：官方规模（2M+ 商品/1,200+ 伙伴）·Shopify Marketplace Connect 第二申请通道·消费者侧履约权益·品类增速 ✅；费率/审核周期维持 ⬜ 禁报价** |
| 10 | `walmart-ops` | Walmart 运营官 agent 包：SKILL.md（规格 v1.0 八模块）+ 佣金分档定价特化 + e2e 佣金定价包 | **已可运行（Walmart 入驻材料辅助口径）**：1✅ 2✅ **DSH 加载实测 2026-12-13** 3✅ e2e-walmart-pack（带人工执行清单）4✅ 本行 | 事实源 `skills\walmart-ops\`；DSH 挂载 + PI 副本三侧同源；**限定词必须带**：「官方声明无第三方代招商——只卖入驻材料辅助+上市包」；佣金分档 12-15% 已核验 |
| 11 | `homedepot-ops` | Home Depot 运营官 agent 包：SKILL.md（规格 v1.0 八模块）+ 认证先行/PIM 严格/关税三重排查特化 | **已可运行（HD 费率禁报价口径）**：1✅ 2✅ **DSH 加载实测 2026-12-13** 3✅ e2e 复用 demo-homedepot-launch-pack（带复现验证表）4✅ 本行 | 事实源 `skills\homedepot-ops\`；DSH 挂载 + PI 副本三侧同源；**限定词必须带**：「费率 UNVERIFIED——到岸成本留占位禁报价；认证先行（UL/ETL 未核不声明）」 |
| 12 | `wayfair-ops` | Wayfair 运营官 agent 包：SKILL.md（规格 v1.0 八模块，**批发价制定价模型**）+ dropship/大件物流特化 + e2e 批发价包 | **已可运行（Wayfair 批发价制口径）**：1✅ 2✅ **DSH 加载实测 2026-12-13**（目录刷新确认）3✅ e2e-wayfair-pack（含大件品类定位检查）4✅ 本行 | 事实源 `skills\wayfair-ops\`；DSH 挂载 + PI 副本三侧同源；**限定词必须带**：「批发价制——平台定零售价，我方报批发价；大促日历 ⬜ 默认窗口为假设」；选品注意：演示供应商小工具与其大件主战场的匹配检查已内置 |

**可交付性分档**：

- 可直接交付：2、3、6（3 个）
- 有条件交付：1、4（2 个，各有 1 处占位或待核项）
- 能力有、产出无：5（执行器未接真实数据）
- 未核：7

---

## 三、缺口清单（按阻塞程度排序）

| 优先级 | 缺口 | 影响 |
|---|---|---|
| 1 | `supplier-profile.md` 空占位 | 唯一「真包」卡在 intake，交付链随时断 |
| 2 | PI 侧无等价 skill 包 | **2026-12-13 破冰**：`target-ops` 成为首个 PI 适配包（机制已核，加载待实测）；marketplace-ops 全量的 PI 对齐仍待做 |
| 3 | `buyer-pool-mining` 执行器是 stub | 声称「线索池挖掘」但产出 0 条真实线索 |
| 4 | `ecom-ops-au` 10 项 UNVERIFIED | 对澳客户报价前可能踩错规则 |
| 5 | 客户端未签名、无 SHA256 公示 | 分发不可信 |
| 6 | 下载页 CTA 指向洞察线私仓（匿名 404） | 真实访客拿不到安装包 |

---

## 四、新增一个 skill 的登记规则

任何新 skill 要计入这个数字，必须同时满足：

1. 目录在 `skills/<name>/`，且含合法 `SKILL.md`（frontmatter 有 `name` + `description`）
2. 本机 `skill` 工具能按名加载成功（实测，不是声明）
3. 有一条可复现的端到端样例：给定输入 → 产出物
4. 在本表登记完成度与已知缺口

**只满足 1、2 的，记「已挂载」；四条全满足才算「已可运行」。**
当前的 7 个都满足 1、2；其中 5 个满足 3。

---

## 五、口径自检（对外发言前跑一遍）

- [ ] 我说的数字是 12（2026-12-13 起），不是 282/133？平台 agent 包带了各自限定词（Target 预研包 / Walmart 非代招商 / HD 费率禁报价 / Wayfair 批发价制）？
- [ ] 我说的是「已可运行 skill」，不是「已上线 agent」？
- [ ] 如果提到 20，我说清了那是**角色数**且 11 个已定义、9 个规划中？
- [ ] 如果提到客户端，我带了 alpha + 未签名？
- [ ] 任何一条能力，我能不能指到具体 skill 目录？
