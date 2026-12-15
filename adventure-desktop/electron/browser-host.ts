// Adventure Retail 桌面客户端 · 浏览器能力宿主(cap-1)。
// 以 Electron 隐藏 BrowserWindow 实现 pi-kernel BrowserHost 协议:
// 单例窗口懒创建、空闲自动销毁;页面交互经 webContents.executeJavaScript,
// 参数全部 JSON 序列化注入,不做字符串拼接(防脚本注入)。
import type { BrowserWindow as BrowserWindowType } from 'electron'
import type { BrowserHost, BrowserPageItem } from '../../pi-kernel/extensions/browser.ts'

type BW = InstanceType<typeof BrowserWindowType>

export interface ElectronBrowserHostOptions {
  /** 运行时 BrowserWindow 构造器(electron 在 jiti ESM interop 下经 createRequire 注入) */
  BrowserWindow: typeof BrowserWindowType
  /** 空闲自动关闭毫秒数,默认 5 分钟;0 = 常驻 */
  idleTimeoutMs?: number
  /** 页面加载超时毫秒数,默认 30000 */
  loadTimeoutMs?: number
}

interface SnapshotScriptResult {
  ok: boolean
  error?: string
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/** ref(e0/e1…) → 索引;非法格式抛错 */
function refIndex(ref: string): number {
  if (!/^e\d+$/.test(ref)) throw new Error(`浏览器操作失败:ref 格式非法(${ref}),应为 e0/e1…`)
  return Number.parseInt(ref.slice(1), 10)
}

export function createElectronBrowserHost(opts: ElectronBrowserHostOptions): BrowserHost {
  const { BrowserWindow } = opts
  const idleTimeoutMs = opts.idleTimeoutMs ?? 5 * 60 * 1000
  const loadTimeoutMs = opts.loadTimeoutMs ?? 30000
  let win: BW | undefined
  let idleTimer: ReturnType<typeof setInterval> | undefined
  let lastTouch = Date.now()

  function destroy(): void {
    if (idleTimer) {
      clearInterval(idleTimer)
      idleTimer = undefined
    }
    if (win && !win.isDestroyed()) win.destroy()
    win = undefined
  }

  function touch(): void {
    lastTouch = Date.now()
  }

  /** 导航完成后等待文档就绪(最多 10s),过滤 SPA 首屏空白 */
  async function waitReady(w: BW): Promise<void> {
    const deadline = Date.now() + 10000
    for (;;) {
      const state = (await w.webContents.executeJavaScript('document.readyState', false)) as string
      if (state === 'complete') return
      if (Date.now() > deadline) return // 超时按现状继续,不阻断
      await new Promise((r) => setTimeout(r, 200))
    }
  }

  function requirePage(w: BW): void {
    const url = w.webContents.getURL()
    if (!url || url === 'about:blank') {
      throw new Error('浏览器会话尚未打开页面,请先 browser_navigate')
    }
  }

  async function ensureWindow(): Promise<BW> {
    if (win && !win.isDestroyed()) return win
    win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 800,
      title: 'Adventure Retail · Browser',
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    win.on('closed', () => {
      win = undefined
    })
    lastTouch = Date.now()
    if (idleTimeoutMs > 0) {
      idleTimer = setInterval(() => {
        if (Date.now() - lastTouch > idleTimeoutMs) destroy()
      }, 30000)
    }
    return win
  }

  return {
    async navigate(url) {
      touch()
      const w = await ensureWindow()
      try {
        await withTimeout(w.webContents.loadURL(url), loadTimeoutMs, `页面加载超时(${loadTimeoutMs}ms):${url}`)
        await waitReady(w)
        const info = (await w.webContents.executeJavaScript(
          '(() => ({ url: location.href, title: document.title }))()',
          false,
        )) as { url: string; title: string }
        return info
      } catch (error) {
        throw new Error(`浏览器导航失败:${String(error)}`)
      }
    },

    async read(selector) {
      touch()
      const w = await ensureWindow()
      requirePage(w)
      const code = selector
        ? `((s) => { const el = document.querySelector(s); return el ? el.innerText : '' })(${JSON.stringify(selector)})`
        : 'document.body.innerText'
      return w.webContents.executeJavaScript(code, false) as Promise<string>
    },

    async snapshot(): Promise<BrowserPageItem[]> {
      touch()
      const w = await ensureWindow()
      requirePage(w)
      // 页面侧维护 window.__arRefs 元素池,ref 与索引一一对应;可见性过滤后截前 200 个
      const code =
        '(() => {' +
        "  const sels = 'a[href], button, input, select, textarea, [role=\"button\"], [role=\"link\"], [role=\"tab\"], [role=\"menuitem\"], [onclick]';" +
        '  const els = Array.from(document.querySelectorAll(sels))' +
        '    .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 })' +
        '    .slice(0, 200);' +
        '  window.__arRefs = els;' +
        '  return els.map((el, i) => ({' +
        "    ref: 'e' + i," +
        '    tag: el.tagName.toLowerCase(),' +
        "    role: el.getAttribute('role') || undefined," +
        '    text: (el.innerText || "").trim().slice(0, 80),' +
        '    id: el.id || undefined,' +
        "    name: el.getAttribute('name') || undefined," +
        "    placeholder: el.getAttribute('placeholder') || undefined," +
        '    value: (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ? String(el.value).slice(0, 80) : undefined,' +
        '    href: el instanceof HTMLAnchorElement ? String(el.href).slice(0, 200) : undefined' +
        '  }));' +
        '})()'
      return w.webContents.executeJavaScript(code, false) as Promise<BrowserPageItem[]>
    },

    async click(ref) {
      touch()
      const w = await ensureWindow()
      requirePage(w)
      const idx = refIndex(ref)
      const code = `((i) => {
  const el = window.__arRefs && window.__arRefs[i];
  if (!el || !el.isConnected) return { ok: false, error: '元素已失效,请重新 browser_snapshot' };
  el.scrollIntoView({ block: 'center' });
  el.click();
  return { ok: true };
})(${idx})`
      const result = (await w.webContents.executeJavaScript(code, true)) as SnapshotScriptResult
      if (!result.ok) throw new Error(`浏览器点击失败:${result.error ?? '未知错误'}`)
    },

    async type(ref, text, submit) {
      touch()
      const w = await ensureWindow()
      requirePage(w)
      const idx = refIndex(ref)
      const payload = JSON.stringify({ idx, text, submit: submit === true })
      const code = `((p) => {
  const el = window.__arRefs && window.__arRefs[p.idx];
  if (!el || !el.isConnected) return { ok: false, error: '元素已失效,请重新 browser_snapshot' };
  const tag = el.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return { ok: false, error: '元素不是输入框(' + tag + '),无法输入文本' };
  el.scrollIntoView({ block: 'center' });
  el.focus();
  const proto = tag === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  if (desc && desc.set) desc.set.call(el, p.text); else el.value = p.text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  if (p.submit) {
    const form = el.form || el.closest('form');
    if (form && form.requestSubmit) form.requestSubmit();
    else if (form) form.submit();
    else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  }
  return { ok: true };
})(${payload})`
      const result = (await w.webContents.executeJavaScript(code, true)) as SnapshotScriptResult
      if (!result.ok) throw new Error(`浏览器输入失败:${result.error ?? '未知错误'}`)
    },

    async screenshot() {
      touch()
      const w = await ensureWindow()
      requirePage(w)
      const image = await w.webContents.capturePage()
      return image.toPNG()
    },

    close() {
      destroy()
    },
  }
}
