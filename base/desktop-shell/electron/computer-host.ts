// Adventure Retail 桌面客户端 · 计算机操作能力宿主(cap-2)。
// 截屏:Electron desktopCapturer(物理像素,与鼠标坐标系统一致);
// 键鼠:常驻 PowerShell 进程执行 user32(mouse_event/keybd_event/SendInput),
//      首次 Add-Type 编译一次,后续 stdin/stdout 按 JSON 行协议一问一答(串行队列防交错)。
// 打字走 KEYEVENTF_UNICODE,任意 Unicode(含中文)直接上屏,不经输入法。
import { spawn, type ChildProcess } from 'node:child_process'
import type { screen as ScreenType, desktopCapturer as DesktopCapturerType } from 'electron'
import type { ComputerHost } from '../../pi-kernel/extensions/computer.ts'

export interface ElectronComputerHostOptions {
  /** 运行时 electron screen 模块(app ready 后可用) */
  screen: typeof ScreenType
  /** 运行时 electron desktopCapturer 模块 */
  desktopCapturer: typeof DesktopCapturerType
  /** 单条键鼠指令超时毫秒数,默认 15000 */
  commandTimeoutMs?: number
}

type LineResponse = { ok: boolean; error?: string }

const PS_SCRIPT = String.raw`
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ARInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint f, UIntPtr extra);
  [DllImport("user32.dll")] public static extern uint SendInput(uint n, INPUT[] inputs, int size);

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public uint pad;
    public ushort wVk; public ushort wScan; public uint dwFlags; public uint time;
    public IntPtr dwExtraInfo;
    public long pad2;
  }
  public static void ClickAt(int x, int y, uint down, uint up, bool dbl) {
    SetCursorPos(x, y);
    mouse_event(down, 0, 0, 0, UIntPtr.Zero);
    mouse_event(up, 0, 0, 0, UIntPtr.Zero);
    if (dbl) { mouse_event(down, 0, 0, 0, UIntPtr.Zero); mouse_event(up, 0, 0, 0, UIntPtr.Zero); }
  }
  public static void ScrollWheel(int delta) { mouse_event(0x0800, 0, 0, (uint)delta, UIntPtr.Zero); }
  public static void VkDown(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); }
  public static void VkUp(byte vk) { keybd_event(vk, 0, 2, UIntPtr.Zero); }
  public static void TypeText(string s) {
    foreach (char c in s) {
      INPUT[] a = new INPUT[2];
      a[0].type = 1; a[0].wScan = c; a[0].dwFlags = 0x0004;
      a[1].type = 1; a[1].wScan = c; a[1].dwFlags = 0x0006;
      SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));
    }
  }
}
'@
function Get-VK([string]$k) {
  switch ($k) {
    'ctrl' { return 0x11 } 'alt' { return 0x12 } 'shift' { return 0x10 } 'meta' { return 0x5B }
    'enter' { return 0x0D } 'tab' { return 0x09 } 'esc' { return 0x1B } 'space' { return 0x20 }
    'backspace' { return 0x08 } 'delete' { return 0x2E } 'home' { return 0x24 } 'end' { return 0x23 }
    'pageup' { return 0x21 } 'pagedown' { return 0x22 }
    'up' { return 0x26 } 'down' { return 0x28 } 'left' { return 0x25 } 'right' { return 0x27 }
    default {
      if ($k -match '^f([1-9]|1[0-2])$') { return 0x6F + [int]$Matches[1] }
      if ($k.Length -eq 1 -and $k -cmatch '[a-z0-9]') { return [byte][char]::ToUpper($k[0]) }
      throw "unknown key: $k"
    }
  }
}
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim() -eq '') { continue }
  try {
    $r = $line | ConvertFrom-Json
    switch ($r.op) {
      'click' {
        $btn = 'left'
        if ($r.button) { $btn = [string]$r.button }
        $down = 0x0002; $up = 0x0004
        if ($btn -eq 'right') { $down = 0x0008; $up = 0x0010 }
        [ARInput]::ClickAt([int]$r.x, [int]$r.y, $down, $up, ($btn -eq 'double'))
      }
      'type' { [ARInput]::TypeText([string]$r.text) }
      'key' {
        $parts = @((([string]$r.combo).ToLower() -split '\+') | Where-Object { $_ -ne '' })
        $main = $parts[-1]
        $mods = @()
        if ($parts.Count -gt 1) { $mods = $parts[0..($parts.Count - 2)] }
        $mvks = @($mods | ForEach-Object { [byte](Get-VK $_) })
        foreach ($vk in $mvks) { [ARInput]::VkDown($vk) }
        [ARInput]::VkDown([byte](Get-VK $main))
        [ARInput]::VkUp([byte](Get-VK $main))
        foreach ($vk in $mvks) { [ARInput]::VkUp($vk) }
      }
      'scroll' {
        $d = [int]$r.amount * 120
        if ([string]$r.direction -eq 'up') { $d = -$d }
        [ARInput]::ScrollWheel($d)
      }
      default { throw "unknown op: $($r.op)" }
    }
    [Console]::Out.WriteLine('{"ok":true}')
  } catch {
    $msg = $_.Exception.Message | ConvertTo-Json -Compress
    [Console]::Out.WriteLine('{"ok":false,"error":' + $msg + '}')
  }
}
`

export function createElectronComputerHost(opts: ElectronComputerHostOptions): ComputerHost {
  const { screen, desktopCapturer } = opts
  const commandTimeoutMs = opts.commandTimeoutMs ?? 15000

  let proc: ChildProcess | undefined
  let queue: Promise<unknown> = Promise.resolve()
  let pending: { resolve: () => void; reject: (error: Error) => void; buffer: string; timer: ReturnType<typeof setTimeout> } | undefined

  function ensureProc(): ChildProcess {
    if (proc && proc.exitCode === null && !proc.killed) return proc
    const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64')
    proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    proc.on('exit', () => {
      proc = undefined
      if (pending) {
        const cur = pending
        pending = undefined
        clearTimeout(cur.timer)
        cur.reject(new Error('计算机操作服务已退出'))
      }
    })
    proc.stderr?.on('data', (d: Buffer) => console.error(`[computer-host] powershell: ${d.toString('utf8').trim()}`))
    proc.stdin?.on('error', () => {
      /* EPIPE 由 exit 路径统一拒绝 */
    })
    proc.stdout?.on('data', onData)
    return proc
  }

  function onData(chunk: Buffer): void {
    if (!pending || !proc?.stdout) return
    pending.buffer += chunk.toString('utf8')
    const idx = pending.buffer.indexOf('\n')
    if (idx < 0) return
    const line = pending.buffer.slice(0, idx).trim()
    const cur = pending
    pending = undefined
    clearTimeout(cur.timer)
    if (!line) {
      cur.reject(new Error('计算机操作服务无响应'))
      return
    }
    try {
      const resp = JSON.parse(line) as LineResponse
      if (resp.ok) cur.resolve()
      else cur.reject(new Error(`计算机操作失败:${resp.error ?? '未知错误'}`))
    } catch {
      cur.reject(new Error(`计算机操作响应异常:${line.slice(0, 200)}`))
    }
  }

  function request(cmd: Record<string, unknown>): Promise<void> {
    const run = queue.then(
      () =>
        new Promise<void>((resolve, reject) => {
          const p = ensureProc()
          if (!p.stdin || !p.stdout) {
            reject(new Error('计算机操作服务不可用(stdio 缺失)'))
            return
          }
          pending = {
            resolve,
            reject,
            buffer: '',
            timer: setTimeout(() => {
              pending = undefined
              p.kill()
              reject(new Error(`计算机操作超时(${commandTimeoutMs}ms)`))
            }, commandTimeoutMs),
          }
          p.stdin.write(JSON.stringify(cmd) + '\n', (error) => {
            if (error && pending) {
              clearTimeout(pending.timer)
              pending = undefined
              reject(new Error(`计算机操作指令发送失败:${String(error)}`))
            }
          })
        }),
    )
    queue = run.catch(() => {
      /* 队列继续,失败只抛给当次调用 */
    })
    return run
  }

  return {
    async screenshot() {
      // 主屏物理像素为准:DPI 缩放后的截图像素与 SetCursorPos 鼠标坐标一致
      const primary = screen.getPrimaryDisplay()
      const scale = primary.scaleFactor
      const physical = {
        width: Math.round(primary.size.width * scale),
        height: Math.round(primary.size.height * scale),
      }
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: physical })
      const source = sources[0]
      if (!source) throw new Error('计算机截屏失败:未获取到屏幕源')
      const image = source.thumbnail
      const png = image.toPNG()
      const size = image.getSize()
      return { png, width: size.width, height: size.height }
    },

    async click(x, y, button) {
      await request({ op: 'click', x, y, button: button ?? 'left' })
    },

    async type(text) {
      if (text.length === 0) return
      await request({ op: 'type', text })
    },

    async key(combo) {
      await request({ op: 'key', combo })
    },

    async scroll(amount, direction) {
      await request({ op: 'scroll', amount, direction: direction ?? 'down' })
    },

    close() {
      if (pending) {
        pending.reject(new Error('计算机操作服务已关闭'))
        clearTimeout(pending.timer)
        pending = undefined
      }
      if (proc) {
        proc.kill()
        proc = undefined
      }
    },
  }
}
