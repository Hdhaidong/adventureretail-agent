# pi-kernel v2.2.0 — 凭据/文档/产物三模块 + 真实安装器 + 控制 CLI/SDK

**发布日期**: 2026-12-16　**上一版本**: v2.0.0(纯 pi-durable 单栈;v2.1.0 为桌面/面板/调度分发线,见 `dist/RELEASE-NOTES-kernel-2.1.0.md`)
**性质**: minor(内核新增组件与能力面,装配方式不变——统一走 `createNativeKernelApp`)
**性质补充**: 本版同时把审计报告(`docs/audit-openworker-pimono-gap-v1-20261028.md`)与 ADR 0002 附二的**残余差距清单收敛掉可落地项**

## 本版新增(相对 v2.0.0)

### 1. credentials 凭据模块(补 DSH 对照缺口 #1,ADR 0003)

- `durable/credentials-native.ts`:`ar.credentials.vault` defineDoc 真相源
- 安全模型:**env 记账默认不落盘**(值永不进 Doc/JSONL)→ **opt-in 本地 vault**(显式 setFileValue,0600 best-effort)→ **默认脱敏**(maskSecret,全值仅服务面 reveal)→ **显式授权**(identities 登记 agentId → allowedRefs 白名单)
- account(provider/login/credentialRef/status)关联凭据,成审计链
- 工具面只读:`credentials_list`(脱敏)/ `credentials_resolve`(恒脱敏);写仅服务 API(宿主/UI)

### 2. documents + artifacts durable 模块(对齐 OpenWork,「不抄 42 包」三件套之二)

- `durable/documents-native.ts`:命名文档 + 修订历史(近 10 版)+ 标题/正文/标签检索;只读三工具
- `durable/artifacts-native.ts`:产物台账 + 落盘 + sha256 完整性校验(外部篡改可发现)+ 超 8KB 截断读取;路径监狱 = basename 剥除穿越段 + 白名单字符;只读两工具

### 3. npm/git 真实安装器(P0 遗留,分发差距收敛)

- `kernel/core/package-installers.ts`:npm pack(目录离线/真源联网)+ tar 解包;git clone --depth 1(含 #ref 分支);execFile argv 数组,**零 shell 拼接**
- `durable/package-manager-native.ts`:npm/git 源接入,装后按 package.json 归一 name/version(目录自动改名);runner 可注入(测试/定制)

### 4. 控制协议 CLI 入口 + SDK(P0 遗留②)

- `cli/control-main.ts`:内核控制入口,stdin/stdout JSONL 行协议(stdout 只走协议帧,日志一律 stderr);模型经 `AGENT_MODEL_*` env,缺省 faux 可启动
- `kernel/core/control-spawn.ts`:`spawnControlClient`(jiti 拉起 + 管道双工 + list_sessions 握手 + spawn 失败诚实降级)、`bindClientToProcess`(任意双工通道装配)
- `sdk/`:源码 SDK(client/spawn/protocol re-export)+ `scripts/pack-sdk.mjs`(npm pack → dist/ + SHA256);**npm 公开发布属对外触达,由人工执行**

### 5. 真实 nodeLoader + facet 依赖重绑(P0 遗留③)

- `kernel/core/node-loader.ts`:临时唯一路径副本 + jiti 直跑(实测口径:jiti `moduleCache:false` 无效、`?query` 被当路径,均弃用);契约自模块命名导出 `contract`,缺失诚实降级
- `kernel/core/hot-reload.ts`:HotHost 增 `resolve(facet)`(实时查当前提供方,依赖方不持旧引用)、`dependentsOf`;reload 成功后广播 `host/rebound`(影响 facet + 依赖方清单)

## 修复(品牌剥离遗留)

- `selftest-cli-slash` / `selftest-base-api`:自建临时知识包夹具,断言对齐「零内置知识包」现状(内置 mic-platform 包已随品牌剥离移除)

## 验证

- `npm test` **67/67 套件全绿,EXIT 0**(61 既有 + 6 新增:selftest-credentials-native / documents-native / artifacts-native / package-installers / node-loader / control-spawn)
- `npm run typecheck` **0 错误**
- 工程细节:Doc 泛型全 type alias(JsonObject 约束);mutate 显式 return + JSON 洗白(chord tracker 代理不外漏,防 settled overlay);Windows 清理重试
- **真实执行验证(提权实测,0 跳过)**:
  - `selftest-package-installers` **11 断言全过**——npm pack(目录离线)→ tar 解包 → git clone --depth 1(含 #ref)→ 门面 install/list/uninstall 全链
  - `selftest-control-spawn` **8 断言全过**——spawn CLI(jiti)→ list_sessions 握手 → prompt 往返 → 有序退出
  - 提权实测揪出并修复 3 个真实缺陷:① npm 安装 tar `-C` 前未建 target 目录;② CLI 入口守卫取 `argv[1]`,jiti 直跑时脚本路径在 `argv[2]`(入口从未启动);③ 启动期到达的协议行被 readline 丢失——已加**启动期行缓冲**与**在途帧排干退出纪律**
- 受限沙箱内跑 `npm test` 时,上述两段仍会显式跳过(子进程管道 spawn EPERM,DSH 文档边界)——不冒充通过,以提权实测为准

## 状态口径

- 内核版本:`pi-kernel/package.json` **2.2.0**(TS 内核线;v2.1.0 已被桌面/面板/调度分发线占用)
- 仓级 `VERSION`(3.0.0)与 dist 发布 zip:**不动,留人工**——打包/发版属对外触达
- 测试跳过项复核:**已完成**(提权实测口径见「验证」节;受限沙箱内 npm test 仍显式跳过该两段)

## 升级指引

- 装配不变:`createNativeKernelApp(...)`;新增服务位 `kernel.credentials` / `kernel.documents` / `kernel.artifacts`
- 新包安装:`kernel.packages.install('npm:name@ver' | 'git:url#ref' | 'local:path')`
- 外部控制:`spawnControlClient({ repoRoot, stateDir, model? })` → `client.prompt/steer/abort/clear_queue`
- 凭据:`kernel.credentials.setEnvRef(ref, kind, ENV_NAME)`(默认)或 `setFileValue(...)`(opt-in);agent 侧走 `credentials_resolve` 工具(恒脱敏)
