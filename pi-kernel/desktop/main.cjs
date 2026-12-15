// desktop/main.cjs — Electron 桌面壳：加载 PI 控制台，健康检查失败时给重试页
const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron')
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs')
const { join, dirname } = require('node:path')

const DEFAULT_URL = 'http://127.0.0.1:8901'
let mainWindow = null

function configPath() {
  return join(app.getPath('userData'), 'config.json')
}

function loadConfig() {
  const fallback = { baseUrl: process.env.AR_CONSOLE_URL || DEFAULT_URL }
  try {
    const raw = JSON.parse(readFileSync(configPath(), 'utf8'))
    return { baseUrl: String(raw.baseUrl || fallback.baseUrl) }
  } catch {
    return fallback
  }
}

function saveConfig(config) {
  try {
    mkdirSync(dirname(configPath()), { recursive: true })
    writeFileSync(configPath(), JSON.stringify(config, null, 2), 'utf8')
  } catch {
    /* ignore */
  }
}

async function healthy(baseUrl) {
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/overview`, { method: 'GET' })
    return res.ok
  } catch {
    return false
  }
}

function errorPage(baseUrl, reason) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>无法连接</title>
  <style>
    body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0a0a0c;color:#f5f5f7;
      font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif}
    .card{max-width:520px;padding:28px 30px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:rgba(28,28,30,.7)}
    h1{font-size:20px;margin:0 0 8px}p{color:rgba(235,235,245,.55);font-size:13px;line-height:1.7}
    code{color:#9ecbff}button{margin-top:14px;height:34px;padding:0 16px;border-radius:999px;border:0;background:#0a84ff;color:#fff;font-weight:600;cursor:pointer}
  </style></head><body><div class="card">
  <h1>无法连接 PI 控制台</h1>
  <p>地址：<code>${baseUrl}</code><br>原因：${reason}</p>
  <p>请先在项目根目录运行 <code>npm run cli</code>（或 <code>node scripts/serve-panel.ts</code>），再点重试。</p>
  <button onclick="fetch('/api/overview').then(()=>location.href='${baseUrl}').catch(()=>location.reload())">重试</button>
  </div></body></html>`
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html)
}

async function createWindow() {
  const config = loadConfig()
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    title: 'Adventure Retail',
    backgroundColor: '#0a0a0c',
    autoHideMenuBar: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  const screenshotArg = process.argv.find((arg) => arg.startsWith('--screenshot='))
  if (screenshotArg) app.disableHardwareAcceleration()

  const ok = await healthy(config.baseUrl)
  if (ok) {
    await mainWindow.loadURL(config.baseUrl)
  } else {
    await mainWindow.loadURL(errorPage(config.baseUrl, '连接被拒绝或服务未启动'))
  }

  if (screenshotArg) {
    const out = screenshotArg.slice('--screenshot='.length)
    setTimeout(async () => {
      try {
        const image = await mainWindow.webContents.capturePage()
        require('node:fs').writeFileSync(out, image.toPNG())
        console.log('screenshot:', out)
      } catch (error) {
        console.error('screenshot failed:', error)
      }
      app.quit()
    }, 3000)
  }
}

function buildMenu() {
  const template = [
    {
      label: 'Adventure Retail',
      submenu: [
        { label: '重新加载', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.webContents.reload() },
        { label: '连接设置…', click: () => openSettings() },
        { type: 'separator' },
        { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'toggleDevTools', label: '开发者工具' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
      ],
    },
    {
      label: '帮助',
      submenu: [
        { label: '在浏览器打开', click: () => shell.openExternal(loadConfig().baseUrl) },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function openSettings() {
  const config = loadConfig()
  mainWindow?.webContents.executeJavaScript(`prompt('PI 控制台地址', ${JSON.stringify(config.baseUrl)})`).then(async (value) => {
    if (!value || typeof value !== 'string') return
    const next = value.trim().replace(/\/+$/, '')
    if (!/^https?:\/\//.test(next)) {
      dialog.showErrorBox('地址无效', '必须以 http:// 或 https:// 开头')
      return
    }
    saveConfig({ baseUrl: next })
    const ok = await healthy(next)
    if (!ok) {
      dialog.showMessageBox({ type: 'warning', message: '连接失败', detail: `${next} 不可达，请确认服务已启动。` })
      return
    }
    await mainWindow?.loadURL(next)
  })
}

ipcMain.handle('app:getConfig', () => loadConfig())
ipcMain.handle('app:setBaseUrl', (_event, baseUrl) => {
  if (typeof baseUrl !== 'string' || !/^https?:\/\//.test(baseUrl)) return false
  saveConfig({ baseUrl })
  return true
})

app.whenReady().then(async () => {
  buildMenu()
  await createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
