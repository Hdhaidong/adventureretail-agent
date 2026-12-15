// extensions/computer.ts — 计算机操作能力(durable Extension,desktop cap-2)。
// 工具定义与宿主实现解耦:本文件只定义 computer_* 工具集与 ComputerHost 协议,
// Windows 键鼠/截屏等宿主实现由装配方注入(Adventure Retail 桌面客户端)。
// 截屏为只读免审;点击/输入/按键/滚动均直接作用于用户桌面,全部进写名单,
// 经 autonomy(observe 拦截 / draft 审批 / act 免审)统一管控,执行结果全程审计留痕。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

/** 计算机操作宿主协议:由装配方实现(Electron desktopCapturer + Windows 键鼠等) */
export interface ComputerHost {
  /** 全屏截屏,返回 PNG 字节与屏幕物理尺寸(坐标系统以此为准) */
  screenshot(): Promise<{ png: Uint8Array; width: number; height: number }>
  /** 点击屏幕坐标(物理像素);button 缺省左键 */
  click(x: number, y: number, button?: 'left' | 'right' | 'double'): Promise<void>
  /** 输入文本(作用于当前焦点控件) */
  type(text: string): Promise<void>
  /** 按键或组合键,如 "enter"、"ctrl+c"、"alt+tab"、"ctrl+shift+t" */
  key(combo: string): Promise<void>
  /** 滚动;amount 为格数(每格约 3 行),direction 缺省 down */
  scroll(amount: number, direction?: 'up' | 'down'): Promise<void>
  /** 释放宿主资源 */
  close(): void
}

export interface ComputerCapability {
  readonly extension: Extension
  /** 交互类工具名单(过 autonomy 管控:observe 拦截 / draft 审批 / act 免审) */
  readonly writeTools: readonly string[]
  close(): void
}

export interface ComputerCapabilityOptions {
  host: ComputerHost
}

/** 组合键格式:任意个修饰键(ctrl/alt/shift/meta)+ 主键,以 + 连接;主键为单字符/F1-F12/命名键 */
const MAIN_KEY = '[a-z0-9]|f\\d{1,2}|enter|esc|tab|space|backspace|delete|home|end|pageup|pagedown|up|down|left|right'
const COMBO_RE = new RegExp(`^(?:(?:ctrl|alt|shift|meta)\\+)*(?:${MAIN_KEY})$`, 'i')

function parseCombo(combo: string): { mods: string[]; main: string } {
  const parts = combo.split('+').map((p) => p.trim().toLowerCase()).filter(Boolean)
  const main = parts.pop() ?? ''
  return { mods: parts, main }
}

export function createComputerCapability(opts: ComputerCapabilityOptions): ComputerCapability {
  const host = opts.host

  const screenshot = defineTool({
    name: 'computer_screenshot',
    description: '截取整个屏幕为 PNG 图片返回,并附屏幕尺寸;后续 click/type/key/scroll 的坐标以截图像素为准',
    parameters: Type.Object({}),
    async execute() {
      const shot = await host.screenshot()
      return {
        output: [
          {
            type: 'image' as const,
            data: Buffer.from(shot.png).toString('base64'),
            mimeType: 'image/png',
          },
        ],
        details: { width: shot.width, height: shot.height, bytes: shot.png.byteLength },
      }
    },
  })

  const click = defineTool({
    name: 'computer_click',
    description: '点击屏幕坐标(写操作,需审批)。x/y 为物理像素,以 computer_screenshot 返回的尺寸为准;button 可选 left(默认)/right/double',
    parameters: Type.Object({
      x: Type.Number({ description: '横坐标(物理像素)' }),
      y: Type.Number({ description: '纵坐标(物理像素)' }),
      button: Type.Optional(Type.Union([Type.Literal('left'), Type.Literal('right'), Type.Literal('double')], { description: 'left 左键(默认) / right 右键 / double 双击' })),
    }),
    async execute(args) {
      await host.click(Math.round(args.x), Math.round(args.y), args.button)
      return {
        output: [{ type: 'text' as const, text: `已点击 (${args.x}, ${args.y})${args.button ? ` · ${args.button}` : ''}` }],
        details: { x: args.x, y: args.y, button: args.button ?? 'left' },
      }
    },
  })

  const typeTool = defineTool({
    name: 'computer_type',
    description: '向当前焦点控件输入文本(写操作,需审批)。需先用 computer_click 聚焦到输入框',
    parameters: Type.Object({
      text: Type.String({ description: '要输入的文本' }),
    }),
    async execute(args) {
      await host.type(args.text)
      return {
        output: [{ type: 'text' as const, text: `已输入 ${args.text.length} 字符` }],
        details: { chars: args.text.length },
      }
    },
  })

  const key = defineTool({
    name: 'computer_key',
    description: '按一次键或组合键(写操作,需审批)。如 "enter"、"tab"、"ctrl+c"、"alt+tab"、"ctrl+shift+t"',
    parameters: Type.Object({
      combo: Type.String({ description: '按键组合,修饰键(ctrl/alt/shift/meta)+主键以 + 连接,如 ctrl+c' }),
    }),
    async execute(args) {
      if (!COMBO_RE.test(args.combo)) {
        throw new Error(`按键格式非法(${args.combo}),应如 enter / ctrl+c / alt+tab`)
      }
      await host.key(args.combo)
      const { mods, main } = parseCombo(args.combo)
      return {
        output: [{ type: 'text' as const, text: `已按键 ${args.combo}` }],
        details: { mods, main },
      }
    },
  })

  const scroll = defineTool({
    name: 'computer_scroll',
    description: '滚动鼠标滚轮(写操作,需审批)。amount 为格数(每格约 3 行),direction 缺省 down',
    parameters: Type.Object({
      amount: Type.Number({ description: '滚动格数(正整数,每格约 3 行)' }),
      direction: Type.Optional(Type.Union([Type.Literal('up'), Type.Literal('down')], { description: 'down 向下(默认) / up 向上' })),
    }),
    async execute(args) {
      const amount = Math.max(1, Math.min(20, Math.round(args.amount)))
      await host.scroll(amount, args.direction)
      return {
        output: [{ type: 'text' as const, text: `已${args.direction === 'up' ? '向上' : '向下'}滚动 ${amount} 格` }],
        details: { amount, direction: args.direction ?? 'down' },
      }
    },
  })

  const extension: Extension = defineExtension({
    name: 'computer-capability',
    tools: [screenshot, click, typeTool, key, scroll],
  })

  return {
    extension,
    writeTools: ['computer_click', 'computer_type', 'computer_key', 'computer_scroll'],
    close() {
      host.close()
    },
  }
}
