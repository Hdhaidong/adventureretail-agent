# Adventureretail Agent · panel-next（前端原型）

> Vite + React 18 + TypeScript + Tailwind 原型，复用现有 PI 控制台 `/api`（Vite 代理到 `127.0.0.1:8901`）。

## 运行

```bash
# 先起 PI 控制台（API）
cd ..
npm run cli          # 或 node scripts/serve-panel.ts，端口 8901

# 再起原型
cd panel-next
npm install
npm run dev          # http://127.0.0.1:5174
```

深链：`?view=overview|tasks|notifications|webhooks|persona|insights`

## 结构

```
panel-next/
  vite.config.ts      /api、/events 代理到 8901
  tailwind.config.js  SwiftUI 设计 token（bg/card/line/accent/radius）
  src/
    api.ts            fetch 封装 + 类型
    App.tsx           侧栏 + 概览/任务/通知/Webhook/Persona/洞察
    index.css         Tailwind + glass/field/btn/tag 组件层
```

## 与现有 panel/ 的关系

- `panel/`：零构建、由 `durable/projections.ts` 直接托管，生产默认；
- `panel-next/`：设计原型，验证 React/Tailwind 方案；成熟后可替换或抽组件。

## PWA / 移动端

- `public/manifest.webmanifest` + `public/icon.svg` + `public/sw.js`
- 生产构建自动注册 Service Worker（离线壳；`/api`、`/events` 不缓存）
- 响应式：<768px 侧栏变抽屉（☰ 打开、遮罩关闭）
- 安装：浏览器「添加到主屏幕」；`npm run build` 后 `dist/` 含 manifest/sw/icon

## 状态

- `npm run build` 通过（tsc + vite build）；
- 已截图验证：`docs/react-overview.png`、`docs/react-webhooks.png`、`docs/react-persona.png`；
- 尚未接入：SSE 实时刷新、审批/网关/业务清单页。
