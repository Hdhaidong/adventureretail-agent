# pi-kernel v2.4.0 — 竞品对齐批次Ⅰ

**发布日期**: 2026-12-16　**上一版本**: v2.3.0(原生 agent 零业务化 + 真实渠道适配器)
**性质**: minor(对齐批次:能力面三件,均带 selftest)
**对标来源**: Codex(架构/沙箱)· 上游 pi(对齐矩阵残项)· Claude Desktop(MCP 语义基准)——见 `docs/upstream-alignment-20261216.md` 与对比集口径(audit 文档 2026-12-16 修订)

## ① bash 强制经 SandboxProvider(对齐 Codex 隔离威胁模型)

- **背景**:差距清单 #2「OS 级沙箱」——Codex 在 syscall 层强制(Seatbelt/Landlock);pi-kernel 语义三层(命令策略→审批升级→路径监狱)已完备
- **本版动作**:`kernel-native` 装配选项暴露 `codingTools.sandbox`——'local'(本机透传)/ 'docker'(容器隔离,v2.2.0 已有实现)/ 自定义实例
- **探针实证**:bash 执行必经 `provider.run`(cwd=工作区锚点、原始命令透传),无旁路;审批升级协议(首拒→原样重试→放行)一致生效——新参数每次重新握手是 DSH 语义,非缺陷
- **边界(诚实)**:Windows 无 syscall 级等价物;本版对齐 = **容器级隔离的接入点** + 可替换供应商。syscall 级强制(如 Windows AppContainer)列为长期项

## ② /model 会话热切换(上游对齐矩阵 #7 残项)

- 协议层:`ControlRpc` 新增 **`set_model`**(缺 model 按协议报错;`onSetModel` 回调交付宿主)
- 装配层:`kernel-native` 把回调接 `root.configure({ model: { provider, modelId } })`——下一回合生效,失败静默不炸协议帧
- 服务面:`NativeControlService.setModel()`;REPL:**`/model`**(查看当前)/ **`/model <id>`**(热切换)
- 对照上游:pi 的 `/model` + `Ctrl+L` 交互等价;我们的切换经 durable configure(审计在 Doc)

## ③ MCP resources/prompts(Claude Desktop 语义基准)

- `McpClient` 新增:`listResources` / `readResource(uri)` / `listPrompts` / `getPrompt(name, args?)`
- in-memory 传输支持可选 handlers;**server 无能力时诚实报错**(不伪装空列表)
- 自测含注册表聚合回归(tools 面不受影响)
- 现状澄清:HTTP/SSE 传输(Streamable HTTP)**v2.3 前已具备**(`createHttpMcpTransport`,selftest-mcp-http)——此前文档头注过期,本版更正

## 验证

- `npm test` **71 套件全绿,EXIT 0**(v2.3.0 的 69 + selftest-model-switch / selftest-coding-sandbox / selftest-mcp-resources)
- `npm run typecheck` **0 错误**
- 沙箱跳过项口径同前(package-installers / control-spawn 真实执行段提权实测已闭环)

## 升级指引

- 沙箱:`createNativeKernelApp({ codingTools: { sandbox: 'docker' } })` ——宿主有 docker 时一行切容器隔离
- 模型热切换:控制协议 `{"method":"set_model","params":{"model":"<id>"}}`;REPL `/model <id>`
- MCP:server 声明 resources/prompts 能力即被客户端发现;无能力 server 的对应调用会收到诚实错误
