// test/selftest-task-binding.ts — P1-⑥ task-queue 会话绑定 + 临时提权自测（taskRunSessionId / resolveElevatedMode / create 持久化）
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTaskQueue, taskRunSessionId, resolveElevatedMode, type QueuedTask, type TaskRun } from '../durable/task-queue.ts'

let passed = 0
function ok(cond: unknown, msg: string): void {
  assert.ok(cond, msg)
  passed++
}

function baseTask(): QueuedTask {
  return {
    id: 't1',
    title: 'x',
    instructions: 'y',
    schedule: null,
    status: 'pending',
    attempts: 0,
    failStreak: 0,
    runCount: 0,
    lastStatus: null,
    nextRunAt: null,
    retryAt: null,
    createdAt: '',
    updatedAt: '',
    maxAttempts: 3,
    maxRuns: 0,
    quarantineAfterRounds: 3,
  }
}

const run: TaskRun = { runId: 'r1', taskId: 't1', trigger: 'manual', startedAt: '', finishedAt: null, status: null }

async function main(): Promise<void> {
  // 1. taskRunSessionId：缺省 new=每轮隔离；same=任务级持久
  ok(taskRunSessionId(baseTask(), run) === '__task__/t1/__run__/r1', '缺省 new 会话按 run 隔离')
  ok(taskRunSessionId({ ...baseTask(), sessionBinding: 'same' }, run) === '__task__/t1/__session__', 'same 会话按任务级持久')

  // 2. resolveElevatedMode：无 elevate 维持 base；elevate 切 act
  ok(resolveElevatedMode('observe') === 'observe', '无 elevate 维持 base')
  ok(resolveElevatedMode('draft', true) === 'act', 'elevate 切 act')
  ok(resolveElevatedMode('act', false) === 'act', 'act + 不 elevate 仍是 act')

  // 3. create 持久化新字段（事件账本回读）
  const root = mkdtempSync(join(tmpdir(), 'task-bind-'))
  const q = createTaskQueue({ stateDir: root, intervalMs: 0 })
  const t = q.create({ title: 'x', instructions: 'y', sessionBinding: 'same', elevate: true })
  ok(t.sessionBinding === 'same' && t.elevate === true, 'create 应持久化 sessionBinding/elevate')
  // 重开回读
  const q2 = createTaskQueue({ stateDir: root, intervalMs: 0 })
  const reloaded = q2.get(t.id)
  ok(reloaded?.sessionBinding === 'same' && reloaded?.elevate === true, '重开回读应保留 sessionBinding/elevate')
  rmSync(root, { recursive: true, force: true })

  console.log(`selftest-task-binding: ${passed} 项断言全部通过`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
