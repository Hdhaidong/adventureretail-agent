# 上游对齐矩阵 · pi-kernel v2.2.0 ↔ 官方 pi（pi.dev 实测口径）

> 核验日期：2026-12-16 · 上游口径来源：pi.dev 官网实测（HTTP 200 全文）· 我方口径：v2.2.0 代码与测试
> 上游关键变化：**MCP 转为内置**（"~~No MCP~~ Now with MCP+Codemode"）· 四模式（interactive/print-JSON/RPC/SDK）· **树形会话**（/tree，分支存单文件）· packages 生态（pi install npm:/git:）· Radius 商业层

## 对齐矩阵

| # | 上游能力（pi.dev 2026-12） | pi-kernel v2.2.0 | 状态 | 说明 |
|---|---|---|---|---|
| 1 | **MCP 内置 + Codemode**（JS 沙箱组合工具调用） | 自研 MCP 客户端（JSON-RPC 2.0，stdio + in-memory + **HTTP/SSE** 传输）；tools + resources + prompts 全语义面（v2.4）；**Codemode ✅（v2.6，kernel/core/codemode.ts：独立进程 + JSONL 工具桥 + 审批咽喉 + 超时强杀）** | 🟢 对齐 | 上游客户端吸收评估仍留 v2.6（schema 迁移绑定） |
| 2 | 四模式：interactive / print-JSON / **RPC** / **SDK** | interactive（agent-native REPL）· RPC（control-rpc JSONL：prompt/steer/abort/clear_queue）· SDK（spawnControlClient + sdk/ 打包件） | 🟢 大体对齐 | RPC/SDK 为 v2.2.0 新补；缺 **print/JSON 单发模式**（pi -p "query" 一发即走，脚本场景） |
| 3 | **树形会话**（/tree 分支导航，分支存单文件，/export HTML，/share gist） | durable 会话 = append-only rollout + compaction，**线性** | ⚪ 声明不做 | **ADR 0005**（2026-12-16）:树形分支破坏 append-only 审计语义;分叉探索由 new_session + experience 召回 + documents 修订历史覆盖。有意设计,非缺口 |
| 4 | Packages：`pi install npm:/git:`（managed root） | package-manager（npm/git/local 三源 + 版本语义 + 装后归一） | 🟢 对齐 | v2.2.0 补齐，协议兼容 pi install 的目标已立 |
| 5 | Extensions 热加载（/reload） | hot-reload native（facet 契约 + 指纹 + 兼容门）+ node-loader 临时唯一路径击穿 + facet resolve 重绑 | 🟢 对齐 | 自研实现，含上游没有的 rebound 事件 |
| 6 | Skills（progressive disclosure，SKILL.md 按需加载） | skills-registry + `.pi/skills/` 挂载（Agent Skills 规范） | 🟢 对齐 | 同一规范 |
| 7 | 15+ 供应商 + `/model` 会话中切换 | AgentModelRoute failover 链（按角色声明）+ OpenAI 兼容网关；**env-key 自动发现 ✅（v2.6，kernel/core/provider-discovery.ts，11 家注册表）**；/model 热切换（v2.4）+ REPL /providers | 🟢（本版闭环） |
| 8 | Compaction 可定制（extension 实现 topic 级/代码感知摘要） | **🟢 更正：定制早已具备**——compaction.ts（857 行）SpanSummarizer 注入式摘要器（不同模型/主题级/代码感知均可经注入实现）+ thresholdPct/capTokens/keepFraction + trim 兜底 + 机械提取 + 事件持久化；cli-app 装配层全参数暴露 | 🟢 |
| 9 | Steering（打断转向）+ follow-up | ControlRpc `steer`（打断+入队，下轮消费）/ `follow_up` | 🟢 对齐 | 语义同构，v2.2.0 自测覆盖 |
| 10 | Permission gates / path protection / sandboxing（以 extension 形态示例） | 内核级：coding-tools 路径监狱 + 审批升级闸门 + session-roots 读写分级 + sandbox-provider（local/docker）+ autonomy 三级 | 🟢 **超越** | 上游是示例扩展，我们是内核治理面（双对标无等价物） |
| 11 | Sub-agents（无内置，extension 示例） | Agent Mesh v0.7（一层嵌套刹车、预算父子组合）+ agent-runtime/react | 🟢 **超越** | 治理加持（预算/深度/自治单调性） |
| 12 | 无权限弹窗（建议容器）/ 无内置 TODO / 无后台 bash（用 tmux） | 同哲学：channels_send 走审批升级；bash 走 coding-tools+gate | 🟢 同向 | 上游「Primitives, not features」与本项目「治理内建」互补 |

## 吸收建议（2026-12-16 v2.6 后更新）

1. ~~print/JSON 单发模式~~ ✅ v2.3.0
2. ~~MCP resources/prompts~~ ✅ v2.4.0 自研(上游客户端吸收评估仍留:v2.6 schema 迁移绑定)
3. ~~/model 热切换~~ ✅ v2.4.0
4. ~~树形会话~~ ⚪ ADR 0005 声明不做
5. ~~Codemode~~ ✅ v2.6.0(独立进程+JSONL 工具桥,审批咽喉不旁路)
6. **schema 系统迁移**(1.10 升级,全工具面重写)——唯一大工程,清单见下方依赖实测
7. Compaction 定制 ✅ 更正为早已具备(SpanSummarizer 注入)

## 依赖漂移:实测结论(2026-12-16,升 1.10 尝试后回滚)

**现状**:安装树 pi-durable/pi-ai/chord **1.4.0** + coding-agent 1.3.0;npm latest 全线 **1.10.0**(monorepo 同步版本)。实测升级 1.4→1.10 后 typecheck 大面积红,已**回滚 1.4.0**(73/73 绿保持)。

**1.10 的三处破坏性变化(实测)**:
1. **schema 系统更换(最大)**:`@earendil-works/pi-ai` 不再导出 `Type`;pi-durable 1.10 的 defineTool parameters 改用 **`@earendil-works/pi-schema`** DSL(`obj/str/num/oneOf/optional...`,与 TypeBox 不同族)——迁移量 = **全仓 ~30 文件的每个 defineTool 参数面重写**
2. **chord 导出重排**:根入口不再导出 `Context`/`copyJson`——`Context`/`BACKGROUND_CONTEXT` 归 `@earendil-works/chord/context`,`copyJson` 归 `@earendil-works/chord/json`(本仓 BACKGROUND_CONTEXT 已用子路径,仅需改 `type Context` 与 copyJson 两类 import)
3. 附带红利:pi-ai 1.10 的 `./compat` 子路径保留旧全局 API;pi-coding-agent 1.10(内置 MCP+Codemode 的版本)

**迁移清单(留 v2.6 决策)**:schema 重写(机械但量大,可逐模块分批)→ Context/copyJson import 修正 → defineDoc/defineExtension 1.10 形态核对 → 73 套件全量回归。**升级收益**:吃上游内置 MCP、与 coding-agent 1.10 同版、消除 fork behind 漂移。**不升级的代价**:停留在 1.4 API,上游 MCP 内置不可用(自研客户端已覆盖 tools 面,resources/prompts v2.4 已自建)。
