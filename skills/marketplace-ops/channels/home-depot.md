# 渠道模块 · Home Depot Marketplace（美国）

> 数据状态：底稿来自 `muse-product-factory/skills/ecom-ops/ecom-ops-us/channels.md`（核验 2026-10-03，带来源 URL，原档见该 skill 引用）。
> 本模块新增整理：2026-12-12。**费用字段 UNVERIFIED，各源冲突，禁止当结论输出。**

## 准入自查表

| 项 | 内容 | 状态 |
|---|---|---|
| 模式 | 3P Marketplace（中国公司可入驻）；另有 1P 门户 suppliers.homedepot.com | ✅ |
| 入驻方式 | 招商窗口期，**2026 仍在华招商** | ✅ |
| 主体资格 | 沿用 ecom-ops-us 渠道地图口径（企业执照；个体工商户未见明确禁止条款——待核） | ⚠️ 待核 |
| 费用 | 各源冲突 | ❌ UNVERIFIED |
| 认证 | 北美认证（UL/ETL）按类目 | ✅ |
| 仓配 | 指定仓配要求 | ✅ |
| 审核周期 | 8–12 周 | ✅ |

## 上架 SOP（渠道特有）

- 类目映射到 HD 的 Taxonomy；建材/工具类目需认证文件先备齐再提交。
- 属性模板：HD PIM 字段比 Amazon 严格，缺属性会直接被拒——首版 listing 表按 HD 字段清单建（字段级清单待 M2 回填）。
- 上市包走 `launch-pack-template.md`，渠道填 Home Depot，附认证文件清单。

## 运营节奏

- 建材/修缮季节性：春季 3–5 月高峰；黑五/网一节奏与 Amazon 同步（见 ecom-ops-us 运营日历）。
- 关税排查：出货前 HTS 预归类 + 三重排查（301/232/AD-CVD，见 ecom-ops-us 清关节）。

## 缺口（M2 待回填）

1. 费用结构（佣金/月租/其他）——多源冲突，需案头逐源核实。
2. HD PIM 字段级清单。
3. 个体工商户/香港主体是否可入。

## 调研过程记录（2026-12-12）

| 尝试 | 结果 |
|---|---|
| web_search 工具 | ❌ 接口配置错误（DeepSeek search endpoint 未配置，需用户在插件设置修复） |
| DuckDuckGo（www/html 两域名） | ❌ fetch failed |
| Bing（cn 版 + ensearch 国际版） | ❌ 结果被稀释/隐藏，商业查询不可用 |
| 直取 marketplace.homedepot.com | ❌ TypeError（该域名从当前出口不可达） |
| 第三方费率页（bigcommerce / sellerinteractive / webretailer） | ❌ 404（URL 猜测未命中） |
| 本地 curl / Invoke-WebRequest | ❌ schannel SEC_E_NO_CREDENTIALS（环境级 TLS 故障） |

**结论**：费率核实本轮被环境阻塞（阻塞条件：所有搜索通道不可用 + 目标域名出口不可达 + 本地 TLS 故障）。
UNVERIFIED 标注维持，未用任何未核实数字顶替。
