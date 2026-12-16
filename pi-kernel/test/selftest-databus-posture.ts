// test/selftest-databus-posture.ts — 军需官 posture 遗产自测（allowedTopics 允许清单:越权 403 / 精确与前缀通配命中 / 无配置全放行 / replay·tail 同治理）
import assert from 'node:assert/strict'
import { createDataBus } from '../extensions/capability-runtime.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

function main(): void {
  // 1. 未配置 posture:一切放行(向后兼容)
  const open = createDataBus()
  open.publish('draft.gate', { ok: 1 })
  const sub = open.subscribe('anything.*', () => {})
  sub()
  ok(open.replay('draft.gate').length === 1, '未配置 posture 应全放行')

  // 2. 配置 allowedTopics:清单内精确订阅放行(先订后发)
  const bus = createDataBus({ allowedTopics: ['draft.gate', 'data.delivery.*', 'notification.inapp'] })
  const got: string[] = []
  bus.subscribe('draft.gate', (m) => {
    got.push(`${m.topic}:${String((m.payload as { step: number }).step)}`)
  })
  bus.publish('draft.gate', { step: 1 })
  bus.publish('data.delivery.mynext', { pack: 'mynext' })
  bus.publish('secret.topic', { hidden: true })
  ok(got.includes('draft.gate:1'), '清单内精确订阅应放行')

  // 3. 前缀通配命中清单('data.delivery.*' 覆盖 data.delivery.mynext)
  const delivered: string[] = []
  bus.subscribe('data.delivery.*', (m) => {
    delivered.push(m.topic)
  })
  bus.publish('data.delivery.mynext', { pack: 'mynext-2' })
  ok(delivered.includes('data.delivery.mynext'), '前缀通配应命中清单内 topic')

  // 4. 越权订阅 403:清单外 topic / 未覆盖前缀 / 全量
  ok(
    (() => {
      try {
        bus.subscribe('secret.topic', () => {})
        return false
      } catch (e) {
        return String(e).includes('订阅越权(403)')
      }
    })(),
    '越权精确订阅应 403',
  )
  ok(
    (() => {
      try {
        bus.subscribe('other.*', () => {})
        return false
      } catch (e) {
        return String(e).includes('订阅越权(403)')
      }
    })(),
    '未覆盖前缀通配应 403',
  )
  ok(
    (() => {
      try {
        bus.subscribe('*', () => {})
        return false
      } catch (e) {
        return String(e).includes('订阅越权(403)')
      }
    })(),
    '全量订阅应 403(清单未含 *)',
  )

  // 5. replay 同治理:越权 403;清单内回放成功(迟到补课)
  ok(
    (() => {
      try {
        bus.replay('secret.topic')
        return false
      } catch (e) {
        return String(e).includes('订阅越权(403)')
      }
    })(),
    '越权回放应 403',
  )
  const replayed = bus.replay('data.delivery.*', 0)
  ok(replayed.length >= 1 && replayed.every((m) => m.topic.startsWith('data.delivery.')), '清单内回放应拿到事件(迟到补课)')

  // 6. tail 在 posture 下 403(除非清单含 *)
  ok(
    (() => {
      try {
        bus.tail(10)
        return false
      } catch (e) {
        return String(e).includes('订阅越权(403)')
      }
    })(),
    'posture 下 tail 应 403',
  )
  const wide = createDataBus({ allowedTopics: ['*'] })
  wide.publish('anything', { x: 1 })
  ok(wide.tail(10).length === 1, "清单含 '*' 时 tail 放行")

  // 7. 发布不受 posture 限制(允许清单管订阅侧,发布由宿主治理)
  ok(bus.publish('anything.else', { y: 2 }).id > 0, '发布侧不受 posture 限制')

  console.log(`selftest-databus-posture: ${passed} 项断言全部通过`)
}

main()
