# pi-kernel-control-sdk

pi-kernel v2.2.0 控制协议 SDK(源码形态)。外部程序(CLI / 桌面壳 / 任何 Node 进程)用它拉起内核控制入口并精细操控会话。

## 组成

| 文件 | 内容 | 来源 |
|---|---|---|
| `client.ts` | `ControlClient` 类型化客户端(prompt / steer / abort / clear_queue / new_session / follow_up / listSessions) | `kernel/core/control-client.ts` |
| `spawn.ts` | `spawnControlClient`(拉起 `cli/control-main.ts`,管道双工 + list_sessions 握手)、`bindClientToProcess`(任意双工通道装配) | `kernel/core/control-spawn.ts` |
| `protocol.ts` | 请求/响应形状与命令面常量(与内核 ControlRpc 一一对应) | 提炼自 `control-rpc.ts` |

## 用法(零构建,TS 源码直载)

```ts
import { spawnControlClient } from './spawn.ts'

const session = spawnControlClient({
  repoRoot: '/path/to/pi-kernel',       // 含 cli/control-main.ts 与 node_modules/jiti
  stateDir: '/path/to/state',
  model: { baseUrl: 'http://127.0.0.1:3425/v1', name: 'magpie-flash' }, // 缺省 faux
})
await session.handshake                  // list_sessions 往返即协议通
const r = await session.client.prompt('ops', '给我出今天的上架清单')
console.log(r.text)
session.client.steer(r.sessionId!, '先只看 Home Depot')
await session.client.abort(r.sessionId!)
session.stop()
```

## 发布口径

- **TS 源码 SDK**:消费方用 jiti / tsx 直载(与 pi-kernel 运行方式一致),不做编译产物。
- `npm pack` 出 `.tgz` 走 `npm run pack`(scripts/pack-sdk.mjs,产物进 `dist/` + SHA256)。
- **公开发布到 npm registry 属对外触达,由人工执行**(本仓纪律);当前状态 = 打包就绪、未发布。

## 协议

每行一帧 JSON:请求 `{ id, method, params }`,响应 `{ id, ok, result? | error }`;
`method ∈ new_session | prompt | follow_up | abort | steer | clear_queue | list_sessions`。
stdout 只走协议帧,人类可读日志一律 stderr(ready 标记在 stderr)。
