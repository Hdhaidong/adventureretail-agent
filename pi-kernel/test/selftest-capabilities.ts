// test/selftest-capabilities.ts — 桌面能力(browser/computer)发布前自测。
// 覆盖:工具参数校验与 host 转发 / 写名单 / autonomy 三档对能力工具的管控 /
// 只读工具免审 / 审批过闸(headless allow)后执行并留审计。
// 不依赖 Electron:宿主用 mock 实现(记录调用),装配走 durable 底座 + faux provider。
// 运行:npx jiti test/selftest-capabilities.ts

import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux'
import { createDurableApp } from '../durable/app.ts'
import { createAutonomyExtension } from '../durable/autonomy.ts'
import { createApprovalAudit } from '../extensions/approval-audit.ts'
import { createBrowserCapability, type BrowserHost, type BrowserPageItem } from '../extensions/browser.ts'
import { createComputerCapability, type ComputerHost } from '../extensions/computer.ts'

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

const ctx = BACKGROUND_CONTEXT
const TMP_ROOT = join(tmpdir(), 'selftest-capabilities-tmp')

function freshDir(name: string): string {
  const dir = join(TMP_ROOT, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

function readAuditJsonl(stateDir: string): Array<Record<string, unknown>> {
  const file = join(stateDir, 'audit.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').filter((l) => l.trim().length > 0).map((l) => JSON.parse(l) as Record<string, unknown>)
}

function execEntries(stateDir: string, tool: string): Array<Record<string, unknown>> {
  return readAuditJsonl(stateDir).filter((e) => e.event === 'execution' && e.tool === tool)
}

/* ---------------- mock 宿主(记录调用,不依赖 Electron) ---------------- */

interface HostCall {
  op: string
  args: unknown[]
}

function mockBrowserHost(init?: { text?: string; items?: BrowserPageItem[] }) {
  const calls: HostCall[] = []
  let pageText = init?.text ?? '这是页面正文文本,用于读取测试。'
  let items = init?.items ?? []
  const host: BrowserHost = {
    async navigate(url) {
      calls.push({ op: 'navigate', args: [url] })
      return { url, title: '测试页标题' }
    },
    async read(selector) {
      calls.push({ op: 'read', args: [selector] })
      return pageText
    },
    async snapshot() {
      calls.push({ op: 'snapshot', args: [] })
      return items
    },
    async click(ref) {
      calls.push({ op: 'click', args: [ref] })
    },
    async type(ref, text, submit) {
      calls.push({ op: 'type', args: [ref, text, submit] })
    },
    async screenshot() {
      calls.push({ op: 'screenshot', args: [] })
      return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    },
    close() {
      calls.push({ op: 'close', args: [] })
    },
  }
  return {
    host,
    calls,
    setText(t: string) {
      pageText = t
    },
    setItems(i: BrowserPageItem[]) {
      items = i
    },
  }
}

function mockComputerHost() {
  const calls: HostCall[] = []
  const host: ComputerHost = {
    async screenshot() {
      calls.push({ op: 'screenshot', args: [] })
      return { png: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), width: 1920, height: 1080 }
    },
    async click(x, y, button) {
      calls.push({ op: 'click', args: [x, y, button] })
    },
    async type(text) {
      calls.push({ op: 'type', args: [text] })
    },
    async key(combo) {
      calls.push({ op: 'key', args: [combo] })
    },
    async scroll(amount, direction) {
      calls.push({ op: 'scroll', args: [amount, direction] })
    },
    close() {
      calls.push({ op: 'close', args: [] })
    },
  }
  return { host, calls }
}

/* ---------------- 通用:装配一个带能力扩展的 durable app 并跑一轮工具调用 ---------------- */

type DurableApp = Awaited<ReturnType<typeof createDurableApp>>

async function runToolRound(opts: {
  name: string
  extensions: Parameters<typeof createDurableApp>[0]['extensions']
  calls: Array<{ name: string; args: Record<string, unknown> }>
}): Promise<{ app: DurableApp; dir: string }> {
  const dir = freshDir(opts.name)
  // audit 与 app 同 stateDir:execution 条目落同目录 audit.jsonl,供 execEntries 断言
  const audit = createApprovalAudit({ stateDir: dir, headless: 'allow' })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension, ...(opts.extensions ?? [])] })
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage(
      opts.calls.map((c) => fauxToolCall(c.name, c.args as Parameters<typeof fauxToolCall>[1])),
      { stopReason: 'toolUse' },
    ),
    fauxAssistantMessage('能力调用完成'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '执行能力测试' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done', `${opts.name}: submission 应正常结束`)
  return { app, dir }
}

// ---------------------------------------------------------------------------
// 1. browser 六工具全链路:参数校验转发 + host 调用顺序 + 执行审计
// ---------------------------------------------------------------------------
await test('browser 全链路:六工具按序转发参数,审计各留 1 条 execution', async () => {
  const mock = mockBrowserHost({
    items: [
      { ref: 'e0', tag: 'input', text: '', placeholder: '搜索' },
      { ref: 'e1', tag: 'a', text: '链接一', href: 'https://example.com/a' },
    ],
  })
  const browser = createBrowserCapability({ host: mock.host })
  const { app, dir } = await runToolRound({
    name: 'browser-flow',
    extensions: [browser.extension],
    calls: [
      { name: 'browser_navigate', args: { url: 'https://example.com' } },
      { name: 'browser_read', args: {} },
      { name: 'browser_snapshot', args: {} },
      { name: 'browser_screenshot', args: {} },
      { name: 'browser_click', args: { ref: 'e1' } },
      { name: 'browser_type', args: { ref: 'e0', text: '你好世界', submit: true } },
    ],
  })
  await app.close()
  // host 调用顺序与参数
  assert.equal(mock.calls.length, 6, `host 应被调 6 次,实际:${JSON.stringify(mock.calls)}`)
  assert.deepEqual(
    mock.calls.map((c) => c.op),
    ['navigate', 'read', 'snapshot', 'screenshot', 'click', 'type'],
  )
  assert.equal(mock.calls[0]?.args[0], 'https://example.com')
  assert.equal(mock.calls[4]?.args[0], 'e1')
  assert.deepEqual(mock.calls[5]?.args, ['e0', '你好世界', true])
  // 审计:六工具各 1 条 execution 且无错误
  for (const tool of ['browser_navigate', 'browser_read', 'browser_snapshot', 'browser_screenshot', 'browser_click', 'browser_type']) {
    const execs = execEntries(dir, tool)
    assert.equal(execs.length, 1, `${tool} 应有 1 条 execution,实际:${execs.length}`)
    assert.equal(execs[0]?.isError, false, `${tool} 不应为错误`)
  }
  browser.close()
})

// ---------------------------------------------------------------------------
// 2. browser 参数校验:非 http/https 拒绝导航;read 截断;snapshot 上限
// ---------------------------------------------------------------------------
await test('browser_navigate 拒绝非 http/https(isError,不触达 host)', async () => {
  const mock = mockBrowserHost()
  const browser = createBrowserCapability({ host: mock.host })
  const { app, dir } = await runToolRound({
    name: 'browser-url',
    extensions: [browser.extension],
    calls: [{ name: 'browser_navigate', args: { url: 'ftp://example.com' } }],
  })
  await app.close()
  assert.equal(mock.calls.length, 0, '非法 URL 不应触达 host')
  const execs = execEntries(dir, 'browser_navigate')
  assert.equal(execs.length, 1)
  assert.equal(execs[0]?.isError, true, '非法 URL 应为错误执行')
  browser.close()
})

await test('browser_read 截断:超 maxChars 截断并标注', async () => {
  const mock = mockBrowserHost()
  mock.setText('x'.repeat(300))
  const browser = createBrowserCapability({ host: mock.host })
  const { app, dir } = await runToolRound({
    name: 'browser-read',
    extensions: [browser.extension],
    calls: [{ name: 'browser_read', args: { maxChars: 100 } }],
  })
  await app.close()
  const execs = execEntries(dir, 'browser_read')
  assert.equal(execs.length, 1)
  assert.equal(execs[0]?.isError, false)
  assert.ok(
    String(execs[0]?.outputSummary ?? '').includes('已截断至 100'),
    `输出应标注截断,实际:${String(execs[0]?.outputSummary ?? '').slice(0, 80)}`,
  )
  browser.close()
})

await test('browser_snapshot 上限:超过 100 个元素截断为 100/总数', async () => {
  const items: BrowserPageItem[] = Array.from({ length: 105 }, (_, i) => ({ ref: `e${i}`, tag: 'a', text: `链接${i}` }))
  const mock = mockBrowserHost({ items })
  const browser = createBrowserCapability({ host: mock.host })
  const { app, dir } = await runToolRound({
    name: 'browser-snap',
    extensions: [browser.extension],
    calls: [{ name: 'browser_snapshot', args: {} }],
  })
  await app.close()
  const execs = execEntries(dir, 'browser_snapshot')
  assert.equal(execs.length, 1)
  assert.equal(execs[0]?.isError, false)
  assert.ok(
    String(execs[0]?.outputSummary ?? '').includes('100/105'),
    `输出应标注 100/105,实际:${String(execs[0]?.outputSummary ?? '').slice(0, 80)}`,
  )
  browser.close()
})

// ---------------------------------------------------------------------------
// 3. computer 工具:combo 校验 / 坐标 round / scroll clamp / 参数转发
// ---------------------------------------------------------------------------
await test('computer 全链路:五工具转发,坐标取整、scroll 钳制 1-20', async () => {
  const mock = mockComputerHost()
  const computer = createComputerCapability({ host: mock.host })
  const { app, dir } = await runToolRound({
    name: 'computer-flow',
    extensions: [computer.extension],
    calls: [
      { name: 'computer_screenshot', args: {} },
      { name: 'computer_click', args: { x: 10.6, y: 20.4, button: 'double' } },
      { name: 'computer_type', args: { text: 'hello 中文' } },
      { name: 'computer_key', args: { combo: 'ctrl+shift+t' } },
      { name: 'computer_scroll', args: { amount: 99, direction: 'up' } },
    ],
  })
  await app.close()
  assert.equal(mock.calls.length, 5, `host 应被调 5 次,实际:${JSON.stringify(mock.calls)}`)
  assert.deepEqual(
    mock.calls.map((c) => c.op),
    ['screenshot', 'click', 'type', 'key', 'scroll'],
  )
  assert.deepEqual(mock.calls[1]?.args, [11, 20, 'double'], '坐标应四舍五入(10.6→11, 20.4→20)')
  assert.equal(mock.calls[2]?.args[0], 'hello 中文')
  assert.equal(mock.calls[3]?.args[0], 'ctrl+shift+t')
  assert.deepEqual(mock.calls[4]?.args, [20, 'up'], 'scroll amount=99 应钳制到 20')
  for (const tool of ['computer_screenshot', 'computer_click', 'computer_type', 'computer_key', 'computer_scroll']) {
    assert.equal(execEntries(dir, tool).length, 1, `${tool} 应执行 1 次`)
  }
  computer.close()
})

await test('computer_key 拒绝非法组合(isError,不触达 host)', async () => {
  const mock = mockComputerHost()
  const computer = createComputerCapability({ host: mock.host })
  const { app, dir } = await runToolRound({
    name: 'computer-key',
    extensions: [computer.extension],
    calls: [
      { name: 'computer_key', args: { combo: 'foo' } },
      { name: 'computer_key', args: { combo: 'ctrl+' } },
    ],
  })
  await app.close()
  assert.equal(mock.calls.length, 0, '非法 combo 不应触达 host')
  const execs = execEntries(dir, 'computer_key')
  assert.equal(execs.length, 2)
  assert.ok(execs.every((e) => e.isError === true), '两次非法 combo 均应为错误执行')
  computer.close()
})

// ---------------------------------------------------------------------------
// 4. 写名单:browser click/type 与 computer 四项进写名单
// ---------------------------------------------------------------------------
await test('写名单:browser 两项 + computer 四项', async () => {
  const browser = createBrowserCapability({ host: mockBrowserHost().host })
  const computer = createComputerCapability({ host: mockComputerHost().host })
  assert.deepEqual([...browser.writeTools], ['browser_click', 'browser_type'])
  assert.deepEqual([...computer.writeTools], ['computer_click', 'computer_type', 'computer_key', 'computer_scroll'])
  browser.close()
  computer.close()
})

// ---------------------------------------------------------------------------
// 5. autonomy 管控:draft+deny 拦写工具;只读免审;draft+allow 过闸放行
// ---------------------------------------------------------------------------
await test('autonomy draft+deny:写工具被拦(无 execution),只读工具免审执行', async () => {
  const browserMock = mockBrowserHost({ items: [{ ref: 'e0', tag: 'a', text: '链接' }] })
  const browser = createBrowserCapability({ host: browserMock.host })
  const dir = freshDir('cap-draft-deny')
  const audit = createApprovalAudit({ stateDir: dir, headless: 'deny' })
  const autonomy = createAutonomyExtension({
    mode: 'draft',
    writeTools: [...browser.writeTools],
    approval: audit.gate,
  })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension, autonomy, browser.extension] })
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage(
      [fauxToolCall('browser_navigate', { url: 'https://example.com' }), fauxToolCall('browser_click', { ref: 'e0' })],
      { stopReason: 'toolUse' },
    ),
    fauxAssistantMessage('处理完成'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '导航并点击' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  await app.close()
  // 只读 navigate 免审执行
  assert.equal(execEntries(dir, 'browser_navigate').length, 1, 'draft 模式只读 navigate 应免审执行')
  // 写工具 click 被 headless deny 拦截
  assert.equal(execEntries(dir, 'browser_click').length, 0, 'draft+deny 下 browser_click 不应执行')
  assert.equal(browserMock.calls.filter((c) => c.op === 'click').length, 0, 'host 不应收到 click')
  browser.close()
})

await test('autonomy draft+allow:写工具过闸执行并留审计', async () => {
  const mock = mockComputerHost()
  const computer = createComputerCapability({ host: mock.host })
  const dir = freshDir('cap-draft-allow')
  const audit = createApprovalAudit({ stateDir: dir, headless: 'allow' })
  const autonomy = createAutonomyExtension({
    mode: 'draft',
    writeTools: [...computer.writeTools],
    approval: audit.gate,
  })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension, autonomy, computer.extension] })
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('computer_key', { combo: 'enter' })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('按键完成'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '按回车' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  await app.close()
  const execs = execEntries(dir, 'computer_key')
  assert.equal(execs.length, 1, 'draft+allow 下 computer_key 应过闸执行 1 次')
  assert.equal(execs[0]?.isError, false)
  assert.equal(mock.calls.filter((c) => c.op === 'key')[0]?.args[0], 'enter')
  computer.close()
})

await test('autonomy observe:全部写工具被拦截(含 computer_scroll)', async () => {
  const mock = mockComputerHost()
  const computer = createComputerCapability({ host: mock.host })
  const dir = freshDir('cap-observe')
  const audit = createApprovalAudit({ stateDir: dir, headless: 'allow' })
  const autonomy = createAutonomyExtension({
    mode: 'observe',
    writeTools: [...computer.writeTools],
    approval: audit.gate,
  })
  const app = await createDurableApp({ stateDir: dir, extensions: [audit.extension, autonomy, computer.extension] })
  assert.ok(app.faux)
  app.faux.setResponses([
    fauxAssistantMessage([fauxToolCall('computer_scroll', { amount: 3 })], { stopReason: 'toolUse' }),
    fauxAssistantMessage('已处理'),
  ])
  const sub = await app.root.submit({ type: 'input', content: '滚动' }, ctx)
  const settled = await sub.wait(ctx)
  assert.equal(settled.status, 'done')
  await app.close()
  assert.equal(execEntries(dir, 'computer_scroll').length, 0, 'observe 模式 computer_scroll 不应执行')
  assert.equal(mock.calls.length, 0, 'host 不应收到任何调用')
  computer.close()
})

// ---------------------------------------------------------------------------
console.log(`\n${failed === 0 ? '全部通过' : '存在失败'}:${passed} passed, ${failed} failed`)
if (failed > 0) process.exitCode = 1
