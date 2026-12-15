# ARConsole · SwiftUI 原生客户端

> 目标：macOS 原生控制台，复用 PI 底座 `/api` + SSE 投影。
> 状态：**源码骨架**（本机为 Windows，无法 `swift build` 验证；需 macOS 13+ / Xcode 15+）。

## 运行

```bash
cd clients/swiftui
swift run ARConsole
```

或 Xcode：`open Package.swift` → Run。

## 配置

首次启动点右上角齿轮，填：

- **API Base URL**：PI 控制台地址（如 `http://127.0.0.1:8901`）
- **Bearer Token**：服务端配置了 token 时填写，否则留空

保存到 `~/.ar-console.json`：

```json
{ "baseURL": "http://127.0.0.1:8901", "token": "" }
```

## 已接页面

| 页面 | 端点 |
|---|---|
| 概览 | `GET /api/overview` |
| 任务 | `GET /api/tasks` |
| 通知 | `GET /api/notifications`、`POST /api/notifications/read-all` |
| Webhook | `GET/POST /api/webhooks`、`GET /api/webhooks/deliveries` |
| Persona | `GET/PUT /api/persona` |
| 知识包 | `GET /api/knowledge` |
| 洞察 | `GET /api/insights` |

## 结构

```
Sources/ARConsole/
  App.swift        入口（WindowGroup / hiddenTitleBar）
  Models.swift     API 模型 + 配置读写（~/.ar-console.json）
  APIClient.swift  async/await URLSession + Bearer
  SSEClient.swift  /events 逐行解析（备用）
  ContentView.swift NavigationSplitView + 各页面
```

## 说明

- 写操作（订阅/启停/删除、Persona 切换）走宿主/UI 端点，与浏览器面板一致；
- 端口 8901 是本机 code 模式面板；8900 是 WebUI 形态；
- 网络/证书：默认 http 本机；远程部署请配 HTTPS 与 token；
- 本目录不参与 `npm test` / `tsc`（纯 Swift 工程）。
