# 渠道模块 · Macy's（美国）

> 数据状态：**stub，未回填**（2026-12-12）。全库无任何 Macy's 渠道数据（2026-12-12 全库 grep 为证）。
> 本页只定义要调研什么，禁止把未经核实的记忆当数据写进来。

## 调研任务清单（M2）

| 字段 | 要查什么 | 状态 |
|---|---|---|
| 模式 | Macy's 是否有 3P Marketplace；与 1P vendor 门户（vendor.macys.com 类）的关系 | ⬜ |
| 入驻方式 | 招商入口 URL、是否开放中国主体、邀请制与否 | ⬜ |
| 主体资格 | 中国公司可否直接入驻；需美国实体与否 | ⬜ |
| 费用 | 佣金/月租/其他 | ⬜ |
| 认证与合规 | 类目限制、测试要求（服装为主则含标签合规） | ⬜ |
| 审核周期 | — | ⬜ |
| 仓配与退货 | 履约模式（自发货/指定仓）、退货政策口径 | ⬜ |
| 运营节奏 | Macy's 大促日历（其周年庆/黑五节奏） | ⬜ |
| 上架 SOP | PIM/属性模板、图片规范 | ⬜ |

## 已知线索（仅方向，未核实）

- 用户提供的对标（RETAILTANTRA）把「Sell on Macy's」作为独立服务 SKU 卖（其 handle `sell-on-macy-s`，2026-12-11 更新），说明该渠道存在第三方入驻服务市场。
- **其商品页营销口径（2026-12-12 取自 Shopify JSON，注意这是 RETAILTANTRA 的宣传文案，未经 Macy's 官方核实）**：称 Macy's 有约 200 万在架商品、月访问超 2 亿、主打家具家居。仅作方向参考，禁止写入数据栏。
- 其定价锚点：$75/$150/$250（Starter/Standard/Premium，1–20/21–100/100+ SKU，交付 1 周；计费周期未标注）。见 `adventure-retail/research/retailtantra-benchmark-2026-12-12.md` 第五节。
- 调研方法沿用 ecom-ops-* 案头流程：官方招商页 + 多源交叉，全部带来源 URL。

## 调研过程记录（2026-12-12）

| 尝试 | 结果 |
|---|---|
| 直取 marketplace.macys.com（根路径 + /seller/signup/） | ❌ TypeError，三连失败——该域名从当前出口不可达（非瞬时故障） |
| enterprise.macys.com/suppliers | ❌ TypeError |
| web_search 工具 | ❌ 接口未配置（用户侧插件设置） |
| DuckDuckGo / Bing（含 ensearch） | ❌ 不可达 / 结果稀释 |
| 本地 curl / IWR | ❌ schannel SEC_E_NO_CREDENTIALS（环境级） |

**结论**：本模块维持 stub。阻塞条件（具体）：Macy's 官方入驻域名从本出口不可达，且本会话全部搜索通道不可用。
解除条件：修复 web_search endpoint，或从可达出口重试官方域名。**未回填任何未经核实的"数据"。**
