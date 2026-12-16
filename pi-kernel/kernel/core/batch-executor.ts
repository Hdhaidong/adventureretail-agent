// kernel/core/batch-executor.ts — P1-⑤ 批量任务执行器（对齐星轨 batch-task-executor 的 per-project 并发调度）：
//   enqueue 按 projectId 入队 → drain 按每项目并发上限（pLimit 语义）排空队列。
//   runningByProject / pendingByProject 分别追踪运行中与待跑；结果按 jobId 留存（done/error）。
// 零业务：job.run 是注入的闭包，本层只做调度与限流，不解释 job 内容。

export interface BatchJob<T = unknown> {
  id: string
  projectId: string
  run: () => Promise<T>
}

export type BatchResult<T = unknown> = { status: 'done'; value: T } | { status: 'error'; error: string }

export interface BatchExecutorOptions {
  /** 每项目并发上限（对齐 pLimit 语义）；缺省 2 */
  concurrency?: number
}

export class BatchExecutor {
  private readonly pending = new Map<string, BatchJob[]>()
  private readonly running = new Map<string, Set<string>>()
  private readonly results = new Map<string, BatchResult>()
  private readonly concurrency: number

  constructor(opts: BatchExecutorOptions = {}) {
    this.concurrency = opts.concurrency ?? 2
  }

  enqueue<T>(job: BatchJob<T>): void {
    const queue = this.pending.get(job.projectId) ?? []
    queue.push(job as BatchJob)
    this.pending.set(job.projectId, queue)
  }

  /** 排空某项目的队列：最多 concurrency 个 job 并行，全部跑完才返回；单 job 异常不阻断其它 job */
  async drain(projectId: string): Promise<void> {
    const jobs = this.pending.get(projectId) ?? []
    this.pending.set(projectId, [])
    const running = this.running.get(projectId) ?? new Set<string>()
    this.running.set(projectId, running)

    let next = 0
    const worker = async (): Promise<void> => {
      while (next < jobs.length) {
        const job = jobs[next++]!
        running.add(job.id)
        try {
          const value = await job.run()
          this.results.set(job.id, { status: 'done', value })
        } catch (error) {
          this.results.set(job.id, { status: 'error', error: error instanceof Error ? error.message : String(error) })
        } finally {
          running.delete(job.id)
        }
      }
    }

    const workerCount = Math.max(1, Math.min(this.concurrency, jobs.length))
    await Promise.all(Array.from({ length: workerCount }, () => worker()))
  }

  result<T = unknown>(jobId: string): BatchResult<T> | undefined {
    return this.results.get(jobId) as BatchResult<T> | undefined
  }

  pendingCount(projectId: string): number {
    return this.pending.get(projectId)?.length ?? 0
  }

  runningCount(projectId: string): number {
    return this.running.get(projectId)?.size ?? 0
  }

  /** 快照：各项目的运行中/待跑规模（面板 Batch 视图投影源） */
  snapshot(): Array<{ projectId: string; running: number; pending: number }> {
    const ids = new Set<string>([...this.pending.keys(), ...this.running.keys()])
    return [...ids].map((projectId) => ({
      projectId,
      running: this.runningCount(projectId),
      pending: this.pendingCount(projectId),
    }))
  }
}
