# AR Desktop（Electron 壳）

> 把 PI Web 控制台装进原生窗口：菜单、外链、健康检查、连接设置。
> 不内置浏览器内核以外的业务逻辑 —— 面板仍由 `durable/projections.ts` 提供。

## 运行

```bash
# 1) 起 PI 控制台（API + 面板）
cd ..
npm run cli            # 默认 http://127.0.0.1:8901

# 2) 起桌面壳
cd desktop
npm install
npm start
```

## 配置

优先级：环境变量 > 配置文件 > 默认值。

```bash
AR_CONSOLE_URL=http://127.0.0.1:8901
```

配置文件：`%APPDATA%/ar-desktop/config.json`

```json
{ "baseUrl": "http://127.0.0.1:8901" }
```

菜单 **Adventure Retail → 连接设置…** 可改地址（会先做健康检查）。

## 行为

- 启动先 `GET /api/overview` 健康检查
- 失败显示“无法连接”页（含重试按钮），不会白屏
- 外部链接交给系统浏览器
- 菜单：重新加载 / 连接设置 / 开发者工具 / 在浏览器打开
- `contextIsolation: true`、`sandbox: true`、无 Node 集成

## 打包

已配置 `electron-builder`（`package.json` 的 `build` 字段）：

```bash
cd desktop
npm install
npm run dist        # 当前平台安装包（Windows: release/*.exe / NSIS）
npm run dist:dir    # 仅解包目录，便于本地验证
```

产物目录：`desktop/release/`。

- Windows：NSIS（可选安装目录）
- macOS：dmg
- Linux：AppImage
- 未配置签名/公证；正式分发前需补代码签名与更新源。

## 已知限制

- 只做 Windows/macOS/Linux 桌面壳，不含移动端；
- 不自动拉起 PI 服务（避免端口/日志耦合），需先 `npm run cli`；
- 未做自动更新（electron-updater 后置）。
