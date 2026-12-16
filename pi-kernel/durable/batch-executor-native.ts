// durable/batch-executor-native.ts — 批量任务执行器(官方 pi-durable 原语版,SAW v2 迁移)。
// 纯内存模块(per-project 并发调度,job 是闭包无法持久化),无 defineDoc;只把快照包成 defineExtension + 工具。
// BatchExecutor 复用旧 kernel/core/batch-executor.ts(调度逻辑无需迁移),本模块即 durable 装配面。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import { BatchExecutor, type BatchJob, type BatchResult } from '../kernel/core/batch-executor.ts'

export interface NativeBatchExecutorService {
  readonly extension: Extension
  enqueue<T>(job: BatchJob<T>): void
  drain(projectId: string): Promise<void>
  result<T>(jobId: string): BatchResult<T> | undefined
  snapshot(): Array<{ projectId: string; running: number; pending: number }>
}

export function createNativeBatchExecutor(opts?: { concurrency?: number }): NativeBatchExecutorService {
  const executor = new BatchExecutor(opts)

  const snapshotTool = defineTool({
    name: 'batch_snapshot',
    description: '查看批量任务各项目的运行中/待跑规模',
    parameters: Type.Object({}),
    async execute() {
      const rows = executor.snapshot()
      const text = rows.length ? rows.map((r) => `- ${r.projectId}: running=${r.running} pending=${r.pending}`).join('\n') : '(无批量任务)'
      return { output: [{ type: 'text', text }] }
    },
  })

  const extension = defineExtension({ name: 'batch-executor', tools: [snapshotTool] })

  return {
    extension,
    enqueue: (job) => executor.enqueue(job),
    drain: (projectId) => executor.drain(projectId),
    result: (jobId) => executor.result(jobId),
    snapshot: () => executor.snapshot(),
  }
}

export { BatchExecutor }
export type { BatchJob, BatchResult }
