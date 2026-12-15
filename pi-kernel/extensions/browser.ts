// extensions/browser.ts — 浏览器能力(durable Extension,desktop cap-1)。
// 工具定义与宿主实现解耦:本文件只定义 browser_* 工具集与 BrowserHost 协议,
// Electron 隐藏窗口等宿主实现由装配方注入(Adventure Retail 桌面客户端)。
// 只读工具(navigate/read/snapshot/screenshot)免审;交互工具(click/type)进写名单,
// 经 autonomy(observe 拦截 / draft 审批 / act 免审)统一管控,执行结果全程审计留痕。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

/** 页面可交互元素快照项(ref 供 browser_click / browser_type 引用) */
export type BrowserPageItem = {
  ref: string
  tag: string
  role?: string
  text: string
  id?: string
  name?: string
  placeholder?: string
  value?: string
  href?: string
}

/** 浏览器宿主协议:由装配方实现(Electron 隐藏窗口 / Playwright 等) */
export interface BrowserHost {
  /** 导航到 URL,返回加载后的地址与标题 */
  navigate(url: string): Promise<{ url: string; title: string }>
  /** 读取页面文本(selector 限定范围;缺省整页) */
  read(selector?: string): Promise<string>
  /** 提取可交互元素快照(元素 ref 编号由宿主分配) */
  snapshot(): Promise<BrowserPageItem[]>
  /** 按 ref 点击元素 */
  click(ref: string): Promise<void>
  /** 向 ref 元素输入文本(可选提交) */
  type(ref: string, text: string, submit?: boolean): Promise<void>
  /** 截取当前页面 PNG */
  screenshot(): Promise<Uint8Array>
  /** 释放宿主资源(窗口/上下文) */
  close(): void
}

export interface BrowserCapability {
  readonly extension: Extension
  /** 交互类工具名单(过 autonomy 管控:observe 拦截 / draft 审批 / act 免审) */
  readonly writeTools: readonly string[]
  close(): void
}

export interface BrowserCapabilityOptions {
  host: BrowserHost
  /** browser_read 单次返回上限(字符),默认 20000 */
  maxReadChars?: number
  /** browser_snapshot 单次元素数上限,默认 100 */
  maxSnapshotItems?: number
}

const URL_RE = /^https?:\/\//i

export function createBrowserCapability(opts: BrowserCapabilityOptions): BrowserCapability {
  const host = opts.host
  const maxReadChars = opts.maxReadChars ?? 20000
  const maxSnapshotItems = opts.maxSnapshotItems ?? 100

  const navigate = defineTool({
    name: 'browser_navigate',
    description: '打开或跳转浏览器会话到指定网页(仅 http/https),返回加载后的地址与标题',
    parameters: Type.Object({
      url: Type.String({ description: '目标网址,必须以 http:// 或 https:// 开头' }),
    }),
    async execute(args) {
      if (!URL_RE.test(args.url)) throw new Error(`浏览器导航失败:仅支持 http/https 网址(${args.url})`)
      const info = await host.navigate(args.url)
      return {
        output: [{ type: 'text' as const, text: `已打开:${info.title}\n${info.url}` }],
        details: info,
      }
    },
  })

  const read = defineTool({
    name: 'browser_read',
    description: '读取当前页面文本内容(可选 CSS 选择器限定范围),用于获取页面信息',
    parameters: Type.Object({
      selector: Type.Optional(Type.String({ description: 'CSS 选择器,只读该元素内文本;缺省读整页' })),
      maxChars: Type.Optional(Type.Number({ description: '返回文本上限(字符),默认 20000' })),
    }),
    async execute(args) {
      let text = await host.read(args.selector)
      const limit = args.maxChars ?? maxReadChars
      let truncated = false
      if (text.length > limit) {
        text = text.slice(0, limit)
        truncated = true
      }
      if (text.trim().length === 0) text = '(页面没有可读文本)'
      return {
        output: [{ type: 'text' as const, text: truncated ? `${text}\n\n(已截断至 ${limit} 字符)` : text }],
        details: { chars: text.length, truncated, ...(args.selector ? { selector: args.selector } : {}) },
      }
    },
  })

  const snapshot = defineTool({
    name: 'browser_snapshot',
    description: '提取当前页面可交互元素清单(链接/按钮/输入框等,带 ref 编号),后续 click/type 用 ref 引用元素',
    parameters: Type.Object({}),
    async execute() {
      const items = await host.snapshot()
      const limited = items.slice(0, maxSnapshotItems)
      if (limited.length === 0) {
        return {
          output: [{ type: 'text' as const, text: '(页面没有可交互元素)' }],
          details: { total: 0, returned: 0, items: [] },
        }
      }
      const lines = limited.map((it) => {
        const label = it.text || it.placeholder || it.name || it.id || ''
        const hint = it.href ? ` → ${it.href.slice(0, 80)}` : ''
        return `[${it.ref}] <${it.tag}${it.role ? ` role=${it.role}` : ''}> ${label}${hint}`
      })
      return {
        output: [
          {
            type: 'text' as const,
            text: `页面可交互元素(${limited.length}/${items.length}):\n${lines.join('\n')}`,
          },
        ],
        details: { total: items.length, returned: limited.length, items: limited },
      }
    },
  })

  const click = defineTool({
    name: 'browser_click',
    description: '点击页面上 snapshot 给出的元素(写操作,需审批)。ref 形如 e0/e1…',
    parameters: Type.Object({
      ref: Type.String({ description: '元素引用编号(来自 browser_snapshot,如 e0)' }),
    }),
    async execute(args) {
      await host.click(args.ref)
      return {
        output: [{ type: 'text' as const, text: `已点击元素 ${args.ref}` }],
        details: { ref: args.ref },
      }
    },
  })

  const typeTool = defineTool({
    name: 'browser_type',
    description: '向输入框元素输入文本(写操作,需审批);可选 submit 提交(按回车)。ref 形如 e0/e1…',
    parameters: Type.Object({
      ref: Type.String({ description: '输入框引用编号(来自 browser_snapshot,如 e0)' }),
      text: Type.String({ description: '要输入的文本' }),
      submit: Type.Optional(Type.Boolean({ description: '输入后按回车提交,默认 false' })),
    }),
    async execute(args) {
      await host.type(args.ref, args.text, args.submit === true)
      return {
        output: [
          {
            type: 'text' as const,
            text: `已在 ${args.ref} 输入 ${args.text.length} 字符${args.submit ? ' 并提交' : ''}`,
          },
        ],
        details: { ref: args.ref, chars: args.text.length, submit: args.submit === true },
      }
    },
  })

  const screenshot = defineTool({
    name: 'browser_screenshot',
    description: '截取当前页面为 PNG 图片返回(需先 browser_navigate 打开页面)',
    parameters: Type.Object({}),
    async execute() {
      const png = await host.screenshot()
      return {
        output: [
          {
            type: 'image' as const,
            data: Buffer.from(png).toString('base64'),
            mimeType: 'image/png',
          },
        ],
        details: { bytes: png.byteLength },
      }
    },
  })

  const extension: Extension = defineExtension({
    name: 'browser-capability',
    tools: [navigate, read, snapshot, click, typeTool, screenshot],
  })

  return {
    extension,
    writeTools: ['browser_click', 'browser_type'],
    close() {
      host.close()
    },
  }
}
