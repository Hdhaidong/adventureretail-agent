// durable/autonomy.ts — 自治模式(observe/draft/act,PLAN-v3 M2)。
// 以 ToolTask.beforeTool 钩子落地:非写工具一律放行不写审计;写工具按模式处置——
//   observe:拦截(block 落会话转录 = 留痕,模型与用户可见)
//   draft  :过审批闸门(approval.check;未配置闸门默认拒绝,安全优先)
//   act    :白名单免审放行(全自治)

import { ToolTask, defineExtension, hook, type Extension } from '@earendil-works/pi-durable'

export type AutonomyMode = 'observe' | 'draft' | 'act'

/** 结构化审批接口(extensions/approval-audit.ts 的 ApprovalGate 结构兼容,免跨文件 import) */
export interface AutonomyApproval {
  check(input: { tool: string; input: Record<string, unknown>; reason?: string; required?: boolean }): Promise<{
    approved: boolean
    via: string
    reason?: string
  }>
}

export interface AutonomyOptions {
  mode: AutonomyMode
  /** 视为写操作的工具名单(observe 拦截、draft 审批的作用域);act 模式全放行 */
  writeTools?: string[]
  /** draft 模式的审批闸门;缺省默认拒绝 */
  approval?: AutonomyApproval
}

export function createAutonomyExtension(opts: AutonomyOptions): Extension {
  const writeTools = new Set(opts.writeTools ?? [])
  return defineExtension({
    name: 'autonomy',
    hooks: [
      hook(ToolTask, {
        async beforeTool(call) {
          if (!writeTools.has(call.name)) return undefined
          if (opts.mode === 'observe') {
            return {
              block: `自治模式为 observe:写工具「${call.name}」已拦截。切换 draft(经审批放行)或 act(免审)可执行写操作。`,
            }
          }
          if (opts.mode === 'draft') {
            const approval = opts.approval
            if (!approval) {
              return { block: `自治模式为 draft:写工具「${call.name}」需审批,但未配置审批闸门,默认拒绝。` }
            }
            const decision = await approval.check({
              tool: call.name,
              input: call.arguments,
              required: true,
              reason: `自治模式 ${opts.mode}:写工具需人工确认`,
            })
            if (decision.approved) return undefined
            return {
              block: `自治模式为 draft:写工具「${call.name}」被拒绝(via=${decision.via}${decision.reason ? `,${decision.reason}` : ''})。`,
            }
          }
          return undefined
        },
      }),
    ],
  })
}
