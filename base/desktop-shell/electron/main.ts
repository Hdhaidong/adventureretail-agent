// Adventure Retail 桌面客户端主进程(M2):Electron 壳 + pi 内核 durable 底座 + 桌面壳(左侧栏)。
// 对外口径:开箱即用 · 能力持续更新的品牌 agent(底座名词仅内部使用)。
//
// 启动流程:app ready → 启动内核(控制台端口系统分配 + 随机会话 token)
//         → 注册只读 API 代理 IPC → 创建窗口加载桌面壳 renderer/shell.html(?api=&token=)。
// electron 在 jiti ESM interop 下命名导出为 undefined,经 createRequire 走 CJS require 兜底
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createCliApp, loadBrandEnvFile } from '../../pi-kernel/cli/cli-app.ts'
import { createBrowserCapability } from '../../pi-kernel/extensions/browser.ts'
import { createElectronBrowserHost } from './browser-host.ts'
import { createComputerCapability } from '../../pi-kernel/extensions/computer.ts'
import { createElectronComputerHost } from './computer-host.ts'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'

const { app, BrowserWindow, dialog, ipcMain, screen, desktopCapturer } = createRequire(import.meta.url)('electron') as typeof import('electron')

type BrandApp = Awaited<ReturnType<typeof createCliApp>>

let win: InstanceType<typeof BrowserWindow> | undefined
let kernel: BrandApp | undefined
let sseAbort: AbortController | undefined
let browser: ReturnType<typeof createBrowserCapability> | undefined
let computer: ReturnType<typeof createComputerCapability> | undefined

async function boot(): Promise<void> {
  loadBrandEnvFile() // 仓根 .env(BYO 模型等 AR_* 配置);已设环境变量优先
  // 会话级随机 token:API/SSE 走鉴权,面板经 URL 参数注入(每次启动随机,不落盘)
  const token = randomUUID()
  // cap-1:浏览器能力 —— Electron 隐藏窗口宿主;只读工具免审(navigate/read/snapshot/screenshot),
  // 交互工具(click/type)进写名单过人工审批(draft 模式,原生确认框,默认拒绝;M3 换内嵌审批 UI)
  const browserHost = createElectronBrowserHost({ BrowserWindow })
  browser = createBrowserCapability({ host: browserHost })
  // cap-2:计算机操作能力 —— desktopCapturer 截屏 + 常驻 PowerShell user32 键鼠;
  // 截屏免审;点击/输入/按键/滚动直接作用于用户桌面,全部进写名单过人工审批
  const computerHost = createElectronComputerHost({ screen, desktopCapturer })
  computer = createComputerCapability({ host: computerHost })
  // 技能知识包(分发渠道:DSH/muse 技能经 convert-skills-to-packs 转换后挂进会话)
  // 优先级:AR_SKILLS_DIR env > 打包内置 resources/skills > userData/skills(可空,工具面仍可用)
  const skillsDir =
    process.env.AR_SKILLS_DIR ??
    (existsSync(join(process.resourcesPath ?? '', 'skills')) ? join(process.resourcesPath!, 'skills') : join(app.getPath('userData'), 'skills'))
  kernel = await createCliApp({
    stateDir: join(app.getPath('userData'), 'state').replaceAll('\\', '/'),
    consolePort: 0, // 系统分配,避免与其他实例冲突
    consoleToken: token,
    knowledge: { dirs: [skillsDir.replaceAll('\\', '/')] },
    autonomyMode: 'draft',
    approvalUI: {
      async confirm(title: string, message: string) {
        if (!win || win.isDestroyed()) return false
        const { response } = await dialog.showMessageBox(win, {
          type: 'question',
          buttons: ['允许', '拒绝'],
          defaultId: 1,
          cancelId: 1,
          title,
          message,
          noLink: true,
        })
        return response === 0
      },
    },
    extensions: [browser.extension, computer.extension],
    writeTools: [...browser.writeTools, ...computer.writeTools],
  })
  const base = `http://127.0.0.1:${kernel.consolePort}`

  // M2:只读 API 代理 —— renderer(file:// 页面,origin 为 null)直连内核会被 CORS 拦截,
  // 由主进程带 Bearer 转发;仅放行 GET 语义的 /api/ 只读路径,写操作仍走 panel 自身通道。
  ipcMain.handle('adventure:fetch', async (_e, path: string) => {
    if (typeof path !== 'string' || !path.startsWith('/api/')) return { status: 400, body: null }
    try {
      const resp = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } })
      let body: unknown = null
      try {
        body = await resp.json()
      } catch {
        /* 非 JSON 响应按空 body 处理 */
      }
      return { status: resp.status, body }
    } catch (error) {
      return { status: 0, body: String(error) }
    }
  })

  // M2.5:对话通道 —— renderer 写操作经主进程进程内直调 durable 原语(不走 HTTP,origin null 无 CORS 问题)。
  // 发送:root.submit(input) + wait();requestId 幂等(同 ID 重复提交返回原 submission)。
  ipcMain.handle('adventure:chat', async (_e, content: string) => {
    if (!kernel) return { status: 503, error: 'kernel not ready' }
    if (typeof content !== 'string' || content.trim().length === 0) return { status: 400, error: 'empty content' }
    try {
      const sub = await kernel.root.submit(
        { type: 'input', content: content.trim(), requestId: randomUUID() },
        BACKGROUND_CONTEXT,
      )
      const settled = await sub.wait(BACKGROUND_CONTEXT)
      return { status: 200, settled: String(settled.status) }
    } catch (error) {
      return { status: 0, error: String(error) }
    }
  })

  // M2.5:读取会话消息(root 会话,升序,最多 200 条) —— pi.user/pi.assistant 条目提取文本。
  ipcMain.handle('adventure:entries', async () => {
    if (!kernel) return { status: 503, messages: [] }
    try {
      const conv = await kernel.harness.conversation(kernel.root.id, BACKGROUND_CONTEXT)
      if (!conv) return { status: 404, messages: [] }
      const page = await conv.entries({ order: 'ascending' }, 200, undefined, BACKGROUND_CONTEXT)
      const messages = page.items
        .filter((e) => e.kind === 'pi.user' || e.kind === 'pi.assistant')
        .map((e) => ({ role: e.kind === 'pi.user' ? 'user' : 'assistant', text: entryText(e) }))
        .filter((m) => m.text.length > 0)
      return { status: 200, messages }
    } catch (error) {
      return { status: 0, messages: [], error: String(error) }
    }
  })

  // tm-3:任务管理一级模块 —— renderer 经 IPC 进程内直调 durable task-queue 原语。
  // 读:list + 最近运行;写:create/cancel/runNow(触发即执行,事件经 task.queue → DataBus → SSE 实时回推)。
  ipcMain.handle('adventure:tasks', async () => {
    if (!kernel?.taskQueue) return { status: 503, tasks: [], runs: [] }
    try {
      return { status: 200, tasks: kernel.taskQueue.list(), runs: kernel.taskQueue.runs(30) }
    } catch (error) {
      return { status: 0, tasks: [], runs: [], error: String(error) }
    }
  })
  ipcMain.handle('adventure:taskCreate', async (_e, input: { title?: unknown; instructions?: unknown; schedule?: unknown }) => {
    if (!kernel?.taskQueue) return { status: 503, error: 'kernel not ready' }
    if (typeof input?.title !== 'string' || input.title.trim().length === 0) return { status: 400, error: 'empty title' }
    if (typeof input?.instructions !== 'string' || input.instructions.trim().length === 0) {
      return { status: 400, error: 'empty instructions' }
    }
    try {
      const task = kernel.taskQueue.create({
        title: input.title.trim(),
        instructions: input.instructions.trim(),
        ...(isTaskSchedule(input.schedule) ? { schedule: input.schedule } : {}),
      })
      return { status: 200, task }
    } catch (error) {
      return { status: 400, error: String(error) }
    }
  })
  ipcMain.handle('adventure:taskCancel', async (_e, id: unknown) => {
    if (!kernel?.taskQueue) return { status: 503, error: 'kernel not ready' }
    if (typeof id !== 'string') return { status: 400, error: 'invalid id' }
    try {
      return { status: 200, task: kernel.taskQueue.cancel(id) }
    } catch (error) {
      return { status: 400, error: String(error) }
    }
  })
  ipcMain.handle('adventure:taskRun', async (_e, id: unknown) => {
    if (!kernel?.taskQueue) return { status: 503, error: 'kernel not ready' }
    if (typeof id !== 'string') return { status: 400, error: 'invalid id' }
    try {
      return { status: 200, run: await kernel.taskQueue.runNow(id) }
    } catch (error) {
      return { status: 400, error: String(error) }
    }
  })

  // mc-4:消息频道一级模块 —— renderer 经 IPC 进程内直调 durable message-gateway 原语。
  // 读:channels(拼未读数;channels() 本身不含 unread)+ history;写:send/simulateInbound/
  // markRead 为 UI 专用(AI 外发仍走 draft-gate 审批红线);事件经 channels.inbox → DataBus
  // → SSE 实时回推 renderer。
  ipcMain.handle('adventure:channels', async () => {
    if (!kernel?.messageGateway) return { status: 503, channels: [] }
    try {
      const gw = kernel.messageGateway
      const channels = gw.channels().map((c) => ({ ...c, unread: gw.unread(c.id) }))
      return { status: 200, channels }
    } catch (error) {
      return { status: 0, channels: [], error: String(error) }
    }
  })
  ipcMain.handle('adventure:channelMessages', async (_e, channel: unknown) => {
    if (!kernel?.messageGateway) return { status: 503, messages: [] }
    if (typeof channel !== 'string') return { status: 400, messages: [] }
    try {
      return { status: 200, messages: kernel.messageGateway.history(channel) }
    } catch (error) {
      return { status: 400, messages: [], error: String(error) }
    }
  })
  ipcMain.handle('adventure:channelSend', async (_e, channel: unknown, text: unknown) => {
    if (!kernel?.messageGateway) return { status: 503, error: 'kernel not ready' }
    if (typeof channel !== 'string' || typeof text !== 'string' || text.trim().length === 0) {
      return { status: 400, error: 'invalid channel or text' }
    }
    try {
      return { status: 200, message: kernel.messageGateway.send(channel, text.trim()) }
    } catch (error) {
      return { status: 400, error: String(error) }
    }
  })
  ipcMain.handle('adventure:channelSimulate', async (_e, channel: unknown, text: unknown) => {
    if (!kernel?.messageGateway) return { status: 503, error: 'kernel not ready' }
    if (typeof channel !== 'string' || typeof text !== 'string' || text.trim().length === 0) {
      return { status: 400, error: 'invalid channel or text' }
    }
    try {
      return { status: 200, message: kernel.messageGateway.simulateInbound(channel, text.trim()) }
    } catch (error) {
      return { status: 400, error: String(error) }
    }
  })
  ipcMain.handle('adventure:channelMarkRead', async (_e, channel: unknown) => {
    if (!kernel?.messageGateway) return { status: 503, error: 'kernel not ready' }
    if (typeof channel !== 'string') return { status: 400, error: 'invalid channel' }
    try {
      kernel.messageGateway.markRead(channel)
      return { status: 200 }
    } catch (error) {
      return { status: 400, error: String(error) }
    }
  })

  // tm-5c:审批队列 —— renderer 经 IPC 进程内直调 durable draft-gate 原语。
  // 读:list 过滤可操作状态(pending 待审 / approved 待投递);
  // 写:approve/reject/deliver 为 UI 专用(人工决策红线:AI 只能经模型工具读草稿,不经此通道)。
  ipcMain.handle('adventure:drafts', async () => {
    if (!kernel?.draftGate) return { status: 503, drafts: [] }
    try {
      const all = await kernel.draftGate.list()
      return {
        status: 200,
        drafts: all.filter((d) => d.status === 'pending' || d.status === 'approved'),
      }
    } catch (error) {
      return { status: 0, drafts: [], error: String(error) }
    }
  })
  ipcMain.handle('adventure:draftDecide', async (_e, id: unknown, decision: unknown) => {
    if (!kernel?.draftGate) return { status: 503, error: 'kernel not ready' }
    if (typeof id !== 'string') return { status: 400, error: 'invalid id' }
    if (decision !== 'approve' && decision !== 'reject' && decision !== 'deliver') {
      return { status: 400, error: 'invalid decision' }
    }
    try {
      const gate = kernel.draftGate
      const draft =
        decision === 'approve' ? await gate.approve(id, 'adventure-desktop')
          : decision === 'reject' ? await gate.reject(id, 'adventure-desktop')
            : await gate.deliver(id)
      return { status: 200, draft }
    } catch (error) {
      return { status: 400, error: String(error) }
    }
  })

  win = new BrowserWindow({
    width: 1440,
    height: 900,
    title: 'Adventure Retail',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.on('closed', () => {
    win = undefined
    sseAbort?.abort() // 窗口关闭即中断 SSE 流,避免悬挂连接
  })

  // M3(v0.2.0):SSE 事件桥 —— 主进程消费内核 /events 流,逐事件转发 renderer
  // (renderer 为 file:// 页面 origin null,直连内核会被 CORS 拦截,与 fetchApi 同理走主进程)。
  // 对齐星轨 sse-atoms/useSSEEvent 形态:renderer 经 preload 订阅 adventure:sse-event/state。
  const send = (channel: string, data: unknown) => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, data)
  }
  sseAbort = new AbortController()
  void (async () => {
    try {
      const resp = await fetch(base + '/events', {
        headers: { Authorization: `Bearer ${token}` },
        signal: sseAbort.signal,
      })
      if (!resp.ok || !resp.body) throw new Error('HTTP ' + resp.status)
      send('adventure:sse-state', true)
      const reader = resp.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        let nl: number
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim()
          buf = buf.slice(nl + 1)
          if (!line.startsWith('data:')) continue
          const payload = line.slice(5).trim()
          if (!payload) continue
          try {
            send('adventure:sse-event', JSON.parse(payload))
          } catch {
            send('adventure:sse-event', { topic: 'raw', data: payload })
          }
        }
      }
    } catch {
      /* 流中断(窗口关闭/内核退出):下方 finally 通知 renderer 离线 */
    } finally {
      send('adventure:sse-state', false)
    }
  })()
  // 加载桌面壳(file:// 加载零依赖标准件 renderer 三件套;api/token 经 query 注入)
  await win.loadFile(join(import.meta.dirname, '../renderer/shell.html'), {
    query: { api: base, token },
  })
  console.log(`[adventure-desktop] 就绪 console=${base} stateDir=${kernel.stateDir}`)
}

app.whenReady().then(() => {
  boot().catch((error: unknown) => {
    const message = String(error)
    console.error(`[adventure-desktop] 启动失败:${message}`)
    dialog.showErrorBox('Adventure Retail', `启动失败:${message}`)
    app.quit()
  })
})

app.on('window-all-closed', () => {
  app.quit()
})

// 退出前关停内核(先释放隐藏浏览器窗口,再关控制台 server 与 durable 底座),确保进程干净退出
app.on('will-quit', (event) => {
  browser?.close() // 同步销毁隐藏浏览器窗口(覆盖 boot 失败场景)
  browser = undefined
  computer?.close() // 关停常驻 PowerShell 键鼠服务(覆盖 boot 失败场景)
  computer = undefined
  if (!kernel) return
  event.preventDefault()
  kernel
    .close()
    .catch((error: unknown) => console.error(`[adventure-desktop] 内核关停异常:${String(error)}`))
    .finally(() => {
      kernel = undefined
      app.exit(0)
    })
})

/* ---------------- tm-3:任务调度参数校验(安全降级,不依赖内核内部类型) ---------------- */
type TaskScheduleInput = { kind: 'once' | 'cron'; at?: string; cron?: string; timezone?: string }
function isTaskSchedule(v: unknown): v is TaskScheduleInput {
  if (!v || typeof v !== 'object') return false
  const s = v as { kind?: unknown; at?: unknown; cron?: unknown }
  if (s.kind !== 'once' && s.kind !== 'cron') return false
  if (s.at !== undefined && typeof s.at !== 'string') return false
  if (s.cron !== undefined && typeof s.cron !== 'string') return false
  return true
}

/* ---------------- M2.5:EntryRecord 文本提取(安全降级,不依赖内核内部类型) ---------------- */
function entryText(entry: { model?: ReadonlyArray<unknown> }): string {
  return (entry.model ?? []).map((m) => messageText(m)).filter((t) => t.length > 0).join('\n')
}

function messageText(message: unknown): string {
  if (!message || typeof message !== 'object') return ''
  const content = (message as { content?: unknown }).content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => {
      if (typeof part === 'string') return part
      if (part && typeof part === 'object') {
        const p = part as { type?: unknown; text?: unknown }
        if (p.type === 'text' && typeof p.text === 'string') return p.text
      }
      return ''
    })
    .filter((t) => t.length > 0)
    .join('\n')
}
