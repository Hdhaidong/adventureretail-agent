# 桌面体验对齐 · AR Desktop vs ChatGPT Desktop（2026-12-15 现状更新）

**首版**：2026-12-13　**本次更新**：2026-12-15
**对标物**：ChatGPT Desktop（用户视角，非技术对比）
**触发**：AR Full Desktop v1.0.0 打包完成（109.7MB Electron 内置），对齐桌面用户体验
**2026-12-15 更新依据**：GitHub 成果核验（pi-kernel v2.1.0 Release / adventure-desktop v0.6.0 tag / v0.5.0 Release 资产 + SHA256 校验 / electron-builder.yml 实读）

## 一、体验对齐表

| 步骤 | ChatGPT Desktop | AR Desktop（2026-12-15 现状） | 差距 | 对齐动作 |
|---|---|---|---|---|
| 获取 | chatgpt.com 下载 .exe | GitHub Release 下载 `adventure-retail-Setup-0.5.0.exe` | ✅ 已对齐（NSIS .exe） | — |
| 安装 | 双击 .exe 自动安装 | 双击 NSIS 安装器（可选目录 + 桌面快捷方式） | ✅ 已对齐 | — |
| 首次打开 | 登录 → 直接用 | 双击 → 直接用（模型待配） | ⚠️ 差配 key | 首跑向导已内置 |
| 界面 | 聊天窗口（对话式） | Electron 客户端：左侧三区导航（频道/任务/管理）+ 频道对话 + 输入框 | ⚠️ 形态不同但已有聊天式主视图 | 持续补齐 |
| 能力 | 通用问答 | 挂载技能包后做电商运营 | ✅ AR 独有 | — |
| 数据 | 上传到云 | 全部本地 | ✅ AR 独有 | — |
| 模型 | 只有 GPT | 任意 provider | ✅ AR 独有 | — |
| 多引擎 | 单模式 | L1 只读 / L2 写入 | ✅ AR 独有 | — |
| 大小 | ~200MB（12-13 案头估） | 安装包 169.5MB（v0.5.0） | ✅ 更轻（12-13 的 109.7MB zip 版已更新为 NSIS 安装包） | — |
| 签名 | 已签 | `signAndEditExecutable:false`（仍未签名） | ⏳ 待证书 | signing-guide.md |
| 费用 | $20/月 | API 按量 / 免费本地模型 | ✅ AR 灵活 | — |

## 二、对齐清单（可执行项，2026-12-15 更新）

| # | 对齐项 | 状态 | 做法 |
|---|---|---|---|
| 1 | 自解压安装器 | ✅ 已补齐（v0.5.0 NSIS 安装器已发布） | — |
| 2 | 首跑配 key 向导 | ✅ 已内置（黄字提示） | — |
| 3 | 聊天式 GUI | ✅ Electron 客户端「频道」主视图（v0.6.0 源码）；`ar-chat.ps1` one-shot 仍在 | 持续演进 |
| 4 | 签名 | ⏳ 待证书（electron-builder.yml signAndEditExecutable:false） | signing-guide.md 流程就绪 |
| 5 | 自动更新 | ⬜ 未接线（latest.yml 有，package.json 无 electron-updater、代码无 autoUpdater） | 接 electron-updater 或 pi update |
| 6 | 语音/图片 | ⬜ P3 | 非核心 |
| 7 | 品牌信任 | ⏳ 随发布积累 | — |

## 三、面板布局对标（2026-12-15 实测 UI）

**AR 桌面客户端（Electron，adventure-desktop v0.5.0 / v0.6.0）**
- 左侧栏：折叠按钮 + 品牌 + 新频道；三区主导航 频道 / 任务 / 管理；搜索框 + 分区列表；底部内核状态点 + 版本号
- 主区：频道 = 对话滚动区 + 底部输入卡（附件（即将支持）/ 发送）；任务 = 任务创建表单（手动/单次/周期 + 指令）+ 任务体 + 最近运行；管理 = 设置分组卡片 + 内核控制台 iframe
- 自动化不在主壳，只在「管理 → 内核控制台」内嵌的 pi-kernel panel-next 里（该控制台导航有「自动化」「批量任务」页）
- 侧栏可折叠/拖宽

**AR 桌面包（adventure-retail/desktop，PI DUA，ar-kernel-1.2.zip）——2026-12-15 核实：无任务/自动化操作入口**
- `chat.html`（panel-server `/` 统一桌面 UI）导航：Dashboard / Platforms / Dual Engine / Execute / Notifications
- `panel-ui.html`（`/panel`）标签：Business / Channels / Connections / Notifications / Execute
- `kernel-panel.html`（`/kernel`）：「任务执行」只有 L1/L2 运行按钮；「自动化」是 4 张静态说明卡（Durable Scheduler / Windows Cron / Swarm / Task Graph），没有任务列表 / 创建 / 调度操作
- 自动化实际在脚本层：`durable-host/scheduler.mjs`、`register-cron.ps1`、`swarm.ps1`、`durable-host/multi-agent.mjs`（CLI 级，不是面板功能）
- 截图 `panel-*.png` 的来源是 pi-kernel 旧面板 `panel/index.html`（legacy 回退面板，不是 panel-server 的 UI，也不是 AR 桌面产品面板）；目标布局（对齐星轨）见 [panel-layout-2026-12-15.md](../docs/panel-layout-2026-12-15.md)

**竞品布局（12-13 案头，未复核）**：ChatGPT Desktop = 侧栏会话历史 + 聊天区；DSH Web GUI = 会话 + 工具流；OpenWorkers = Web dashboard + SSE 日志。2026-12-15 本机 web_search/web_fetch 不可用，未在线复核竞品。

## 三·补、2026-12-15 晚间更新（面板 v1 / v1.1 随桌面版发布）

- 桌面客户端最新：**v0.7.3**（内嵌 pi-kernel panel-next v1.1；**内部试用版·不对外**，不签名/不要证书）
  - 面板 v1（`b41fae2`）：星轨 4 常驻 + 4 更多 + 工作区扩展视图、去 pin、侧栏 180–400 拖拽 + 持久化、折叠、会话区（全部/普通/批量）、底栏（设置菜单/消息中心/IM 未装配）、badge dot/count/text、Automation 面板可操作
  - 面板 v1.1（`7203e1c`）：真实路由（History API）+ SPA 深链回退 + `/skills` `/plugins` 重定向 + 旧 `?view=` 兼容；token URL 引导；主题最小契约（`data-theme-surface` ×7 + `ShellClassNames`）
  - v0.7.1 起剔除 legacy `panel/**`（无 CRM 残留）
- **无业务版本口径**：内核底座无业务视图/无 CRM 入口；但桌面发行包（v0.7.0+）内置 **14 个技能知识包**（`resources/skills`），且 pi-kernel 源码仍保留 CRM 投影等业务插件支撑代码（默认不暴露、未装配）。纯内核包 = `ar-kernel-1.3.zip`（不带技能包、无业务 UI/词）
- 竞品对比更新到面板 v1.1：见 `docs/competitor-panel-comparison.png` 与 `docs/panel-layout-2026-12-15.md` 第六节

## 四、结论（2026-12-15）

原 11 项体验表：8 ✅ / 2 ⚠️（首次打开 / 界面形态）/ 1 ⏳（签名）；自动更新 ⬜、语音 P3 仍待办。
任务 / 自动化：内核/脚本层已有（durable scheduler、swarm、Windows cron），但 **AR 桌面包（PI DUA）UI 未暴露**；adventure-desktop 有「任务」页，自动化在「内核控制台」panel-next 里。
AR 独有（ChatGPT 没有的）：技能包扩展、双引擎安全、多模型切换、durable 持久层、本地数据主权、免月费。
需要对齐的是「使用门槛」：签名、自动更新、首跑向导。

**发布状态备注**：adventure-desktop main 已到 v0.6.0（tag，尚无 Release 安装包）；GitHub Release 最新安装包为 v0.5.0。
