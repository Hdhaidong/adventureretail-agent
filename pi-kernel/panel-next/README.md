# Adventureretail Agent · panel-next(v1.3)

> Vite + React 18 + TypeScript + Tailwind 面板(生产前端),消费内核 console `/api`(Vite 代理到 `127.0.0.1:8901`)。**零业务**:业务能力由技能包/宿主注入,面板只呈现机制与状态。

## 视图(16)

- **常驻 4**:新会话(ChatPage)· 自动化(AutomationPage)· 知识库(KnowledgePage)· 能力(CapabilitiesPage,Skill 管理)
- **更多 4**:批量任务(BatchPage)· 模型设置(ModelSettingsPage,含 v2.6 供应商发现+模型热切换)· 智能体设置 · 外观
- **工作区 7**(WORKSPACE_NAV,按序追加):邮件(草稿审批+**真实渠道供应商状态表 v2.5.2**)· 智能体(Persona)· **凭据(CredentialsPage,脱敏零密文 v2.5.1)**· **文档(DocumentsPage,修订历史+全文读回 v2.5.1)**· **产物(ArtifactsPage,sha256 台账 v2.5.1)**· 场景 · 设计
- **设置入口**:更多选项(权限请求/通知/连接)

## 运行

```bash
# 先起内核 console(API)
cd ..
npm run cli          # 端口 8901

# 再起面板(开发)
cd panel-next
npm install
npm run dev          # http://127.0.0.1:5174

# 生产构建(tsc -b + vite;esbuild spawn 需非沙箱环境)
npm run build        # dist/ → 由 cli-app panelDir 自动优先服务
```

## API 面(面板消费的内核投影)

| 端点 | 用途 |
|---|---|
| `/api/overview` `/api/sessions` `/api/tasks` | 汇总/会话/任务 |
| `/api/drafts`(+approve/reject/deliver/edit) | 草稿审批(外发必经人工) |
| `/api/channels` `/api/channels-real`(v2.5.2) | 网关渠道目录 + 真实渠道 provider 状态 |
| `/api/credentials`(v2.5.1) | 凭据脱敏清单 |
| `/api/documents`(+/:id)(v2.5.1) | 文档清单/全文 |
| `/api/artifacts`(+/:id)(v2.5.1) | 产物台账/读回 |
| `/api/providers` `/api/model`(v2.6) | 供应商发现 + 模型热切换(host/UI 写) |
| `/api/persona` `/api/knowledge` `/api/notifications` | Persona/知识包/通知 |
| `/events` | SSE(能力事件全量,topic 过滤) |

## 结构

```
src/
  api.ts hooks.ts navigation.ts(View/WORKSPACE_NAV/VIEW_META) theme.ts appearance.ts
  App.tsx(VIEWS + ROUTES) AppShell.tsx(侧栏/更多/设置菜单)
  pages/ 16 页(PageShell 统一壳;zone/kv-table/tag/btn 组件层)
```

## 状态

- `npm run build` 通过(tsc -b + vite,55+ 模块);dist 由 cli-app panelDir 优先服务
- PWA(manifest/sw)+ 响应式(<768px 抽屉)
- 写端点(草稿审批/模型切换/任务创建)= host/UI 专用;模型工具不可自调(与内核红线同源)
