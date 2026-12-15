# pi-kernel v2.0.0 — 纯 pi-durable 单栈

> 破坏性版本：Cordis 微内核层移除，pi-durable 为唯一运行时源头（ADR 0002）。
> 回退基线：v1.3.0 tag。

## 破坏性变更

- **移除 Cordis 微内核层**：`kernel/{kernel,services,scheduler,events,approval,execpolicy}.ts`、`kernel/plugins/*`（15 个）、`host/kernel-app.ts`（createKernelApp）、`cli/agent-main.ts` 全部墓碑化（历史见 git）
- **装配入口唯一**：`createNativeKernelApp`（durable/kernel-native.ts）
- **selftest.ts 重写**：仅保留纯计算层三段（rollout/context/model-client），Cordis 段移除

## 新增（对标竞品的差异化实现）

### 运行时（14+ durable native 模块）
- **控制协议 + SDK**：prompt/steer/abort/clear_queue（stdin/stdout JSONL + 类型化客户端）
- **分发**：npm/git/local 三源 + 版本语义 + managed install root
- **扩展热加载 + 契约**：facet 契约 + 指纹 + 兼容门
- **Agent 运行时**：20 标准角色（configure 人设切换）+ defineTask 承载单次运行 + 熔断 + 委派治理账本
- **自进化**：经验自动记录/召回/注入（Learning on the Job 对标）
- **编码工具链**：bash/file_read/file_write/file_edit + 路径监狱 + 审批闸门
- **沙箱供应商**：local/docker 双实现（对齐 OpenWork sandbox*）
- **流程引擎**：声明式状态机 + 守卫 + 历史回放（补回 Cordis 移除丢失的能力）
- **邮件全链**：SMTP/MOCK + draft-gate 集成
- **评估体系**：20 角色行为契约 + faux 管线/real 质量双模式

## 验证

- `npm test` **53 套件全绿，EXIT 0**（真实退出码）
- typecheck 0 错误
- 生产入口零 Cordis 导入（grep 实证）

## 升级指引

- 装配：`import { createNativeKernelApp } from './durable/kernel-native.ts'`
- 工具：`defineExtension`/`defineTool`（pi-durable 原语）；Doc 泛型用 type alias
- `defineTask` 服务必须 `registry.install` 且 extension 带 `tasks` 字段
