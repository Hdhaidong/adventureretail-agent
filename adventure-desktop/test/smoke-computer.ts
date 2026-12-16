// test/smoke-computer.ts — cap-2 计算机操作宿主真机冒烟(发布前测试链 t3)。
// 验证点:常驻 PowerShell JSON 行协议(真实 spawn,非 mock):
//   1. scroll 向下 1 格 + 向上回滚(无害真实键鼠,真实 user32 mouse_event)
//   2. 非法键名 → PS 端 throw → {"ok":false} 错误行 → 宿主 reject(错误协议闭环)
//   3. fake desktopCapturer 空屏幕源 → screenshot 明确抛错(注入链路 + 错误分支)
// screenshot 不做像素断言(需真实 Electron 运行时);键鼠协议为本冒烟核心。
// 运行:npx jiti test/smoke-computer.ts
import { strict as assert } from 'node:assert'
import { createElectronComputerHost } from '../electron/computer-host.ts'

let passed = 0
let failed = 0
async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn()
    passed++
    console.log(`  ok  ${name}`)
  } catch (error) {
    failed++
    console.error(`FAIL  ${name}\n      ${String(error)}`)
  }
}

// fake 注入:仅满足宿主构造与 screenshot 错误分支;键鼠路径不经过它们
const fakeScreen = {
  getPrimaryDisplay: () => ({ size: { width: 1920, height: 1080 }, scaleFactor: 1 }),
} as unknown as Parameters<typeof createElectronComputerHost>[0]['screen']
const fakeCapturer = {
  getSources: async () => [],
} as unknown as Parameters<typeof createElectronComputerHost>[0]['desktopCapturer']

const host = createElectronComputerHost({
  screen: fakeScreen,
  desktopCapturer: fakeCapturer,
  commandTimeoutMs: 30_000, // 首次 spawn + Add-Type 编译给足余量
})

await test('真机 scroll:真实 PowerShell 执行 user32 滚轮(向下 1 格,无害)', async () => {
  await host.scroll(1, 'down')
})

await test('真机 scroll 回滚:向上 1 格(抵消上一条)', async () => {
  await host.scroll(1, 'up')
})

await test('错误协议:非法键名 → PS 端 throw → ok:false 行 → 宿主 reject', async () => {
  await assert.rejects(
    host.key('zz9'),
    (error: Error) => {
      assert.ok(error.message.includes('计算机操作失败'), `应为宿主封装错误,实际:${error.message}`)
      assert.ok(error.message.includes('unknown key'), `应含 PS 端原始错误,实际:${error.message}`)
      return true
    },
  )
})

await test('screenshot 错误分支:fake 空屏幕源 → 明确抛错', async () => {
  await assert.rejects(host.screenshot(), /未获取到屏幕源/)
})

await test('close:进程清理无异常', async () => {
  host.close()
})

console.log(`\n${failed === 0 ? '全部通过' : '存在失败'}:${passed} passed, ${failed} failed`)
if (failed > 0) process.exitCode = 1
