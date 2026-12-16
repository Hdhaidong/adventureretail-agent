// durable/sandbox-policy.ts — 命令策略沙箱(Codex execpolicy 语义 × 沙箱供应商)。
// 在真实执行前对命令做声明式裁决:
//   deny —— 命中危险模式直接拒绝(不触达 provider,不给审批机会);
//   ask  —— 走审批升级协议(首次拒绝+机器可读提示 → 原样重试 → 人工确认);
//   allow —— 透传给底层 provider。
// 与路径监狱/审批闸门的关系:监狱管路径边界,闸门管"要不要人确认",本层管"这条命令本身允不允许"。
// 缺省危险集是保守起点(显式列举,不做启发式猜测);宿主可追加自定义规则。

import type { SandboxProvider, SandboxRunOptions, SandboxRunResult } from './sandbox-provider.ts'
import type { ApprovalGate } from '../extensions/approval-audit.ts'

export interface BashPolicyRule {
  /** 匹配模式(字符串=子串包含;RegExp=正则) */
  pattern: string | RegExp
  action: 'deny' | 'ask'
  reason: string
}

/** 缺省危险集:显式列举的不可逆/破坏性命令(保守起点) */
export const DEFAULT_DANGEROUS_RULES: BashPolicyRule[] = [
  { pattern: /rm\s+(-[a-zA-Z]*\s+)*-[a-zA-Z]*r[a-zA-Z]*f/i, action: 'deny', reason: '递归强删(rm -rf)被策略拒绝' },
  { pattern: /\bdel\s+\/[sq]/i, action: 'deny', reason: '递归强删(del /s /q)被策略拒绝' },
  { pattern: /\brd\s+\/s/i, action: 'deny', reason: '递归删目录(rd /s)被策略拒绝' },
  { pattern: /\bformat\b/i, action: 'deny', reason: '格式化命令被策略拒绝' },
  { pattern: /\bmkfs/i, action: 'deny', reason: '建文件系统(mkfs)被策略拒绝' },
  { pattern: /\b(shutdown|reboot)\b/i, action: 'deny', reason: '关机/重启命令被策略拒绝' },
  { pattern: /\breg\s+(delete|add)\b/i, action: 'ask', reason: '注册表写入需人工确认' },
  { pattern: /\b(git\s+push\s+--force|git\s+reset\s+--hard)\b/i, action: 'ask', reason: 'git 破坏性操作需人工确认' },
  { pattern: /\bnpm\s+publish\b/i, action: 'ask', reason: 'npm 发布需人工确认' },
]

export interface PolicySandboxOptions {
  /** 追加规则(排在缺省危险集之后) */
  rules?: BashPolicyRule[]
  /** 'ask' 级裁决的审批闸门(升级协议);缺省 ask 全部按未确认拒绝 */
  gate?: ApprovalGate
}

function matchRule(command: string, rules: BashPolicyRule[]): BashPolicyRule | undefined {
  return rules.find((r) => (typeof r.pattern === 'string' ? command.includes(r.pattern) : r.pattern.test(command)))
}

/** 包装任意 SandboxProvider,加命令策略层 */
export function createPolicySandboxProvider(base: SandboxProvider, opts: PolicySandboxOptions = {}): SandboxProvider {
  const rules = [...DEFAULT_DANGEROUS_RULES, ...(opts.rules ?? [])]
  return {
    get kind() {
      return base.kind
    },
    async run(options: SandboxRunOptions & { command: string }): Promise<SandboxRunResult> {
      const rule = matchRule(options.command, rules)
      if (!rule) return base.run(options)
      if (rule.action === 'deny') {
        throw new Error(`命令被策略拒绝:${rule.reason}(模式命中,不进入执行)`)
      }
      // ask 级:走审批升级协议
      if (opts.gate) {
        const decision = await opts.gate.checkWithEscalation({ tool: 'bash_policy', input: { command: options.command, rule: rule.reason } })
        if (decision.approved) return base.run(options)
        const hint = decision.escalationHint ? ` ${decision.escalationHint}` : ''
        throw new Error(`审批拒绝(${decision.via}):${decision.reason ?? rule.reason}${hint}`)
      }
      throw new Error(`审批拒绝(auto):${rule.reason}(未配置审批闸门,ask 级一律不执行)`)
    },
  }
}
