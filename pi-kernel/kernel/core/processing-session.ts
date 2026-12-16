// kernel/core/processing-session.ts — P1-⑧ 知识库会话化加工（对齐星轨 processing-session-factory 管线）。
// 把静态知识文档经「会话化加工」产出结构化/可用形态：一次加工 = 一个会话（sessionId），
// 按 stages 顺序精炼（chunk→refine→index 由调用方注入），产出留存可回读。
// 零业务：stage 是注入的闭包（真实 LLM 精炼由宿主接 agent.runner 当 stage），本层只做会话编排与留存。

import { randomUUID } from 'node:crypto'

export interface KnowledgeDoc {
  id: string
  content: string
}

export interface ProcessingStage {
  name: string
  /** 加工一个文档：输入 = 上一 stage 的输出（首 stage 为原始 content），ctx 为会话级共享上下文 */
  run: (doc: KnowledgeDoc, ctx: Record<string, unknown>) => string | Promise<string>
}

export type ProcessingSessionResult = {
  sessionId: string
  docId: string
  output: string
  /** 实际走过的 stage 名（error 时为走到失败前的 stage 序列） */
  stages: string[]
  status: 'done' | 'error'
  error?: string
}

export interface ProcessingSessionFactoryOptions {
  stages: ProcessingStage[]
  onEvent?: (type: string, payload: unknown) => void
}

export class ProcessingSessionFactory {
  private readonly results = new Map<string, ProcessingSessionResult>()

  constructor(private readonly opts: ProcessingSessionFactoryOptions) {}

  /** 开启一次会话化加工：按 stages 顺序精炼，产出留存；单 stage 异常不抛出，记 error + 部分输出 */
  async process(doc: KnowledgeDoc): Promise<ProcessingSessionResult> {
    const sessionId = `ps-${randomUUID().slice(0, 8)}`
    const traversed: string[] = []
    const ctx: Record<string, unknown> = {}
    let output = doc.content
    try {
      for (const stage of this.opts.stages) {
        output = await stage.run({ id: doc.id, content: output }, ctx)
        traversed.push(stage.name)
      }
      const result: ProcessingSessionResult = { sessionId, docId: doc.id, output, stages: traversed, status: 'done' }
      this.results.set(sessionId, result)
      this.opts.onEvent?.('processing/done', result)
      return result
    } catch (error) {
      const result: ProcessingSessionResult = {
        sessionId,
        docId: doc.id,
        output,
        stages: traversed,
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      }
      this.results.set(sessionId, result)
      this.opts.onEvent?.('processing/error', result)
      return result
    }
  }

  result(sessionId: string): ProcessingSessionResult | undefined {
    return this.results.get(sessionId)
  }

  count(): number {
    return this.results.size
  }
}
