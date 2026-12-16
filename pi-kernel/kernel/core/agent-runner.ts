// 分层:core(会话引擎)—— Agent 运行时(吸收 OpenClaw Agent Runtime + Automunas Agent 模板)。
// 依赖方向:向下依赖 model-client / turn / context / types,禁止依赖宿主与插件。
// 零依赖纯类:fetch 可注入,可独立测试(假模型服务器)。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ModelClient, type ModelMessage, type ModelToolSpec, type ModelSessionUsage } from './model-client.ts'
import type { SessionManager } from './turn.ts'
import type { AgentAutonomy, AgentDefinition, JsonSchemaField, Logger, ToolResult } from '../types.ts'
import { injectExperiences, type ExperienceStore } from './experience.ts'

export interface AgentToolMeta {
  name: string
  description: string
  requiresApproval?: boolean
  parameters?: Record<string, JsonSchemaField>
}

export interface AgentRunRequest {
  agentId: string
  /** 会话模式:内核侧会话(rollout 记账 + 上下文预算折叠);与 history 二选一,缺省 agent:<id> */
  sessionId?: string
  /** 无状态模式:调用方自带完整对话历史(OpenAI 兼容网关);最后一条 user 即本轮输入 */
  history?: ModelMessage[]
  /** 会话模式下的本轮用户输入 */
  input?: string
  signal?: AbortSignal
  /**
   * 委派血缘(v0.7 Agent Mesh,由 agent_delegate 工具注入,模型不可伪造):
   * 运行前校验父预算(父子组合),运行后花费同时计入父账本;
   * 工具调用携带 depth,一层嵌套刹车据此生效。
   */
  delegation?: { parentId: string; depth: number }
  /** 最终回复的流式增量转发(工具循环中间产物不外推) */
  onDelta?: (delta: string) => void
}

export interface AgentRunResult {
  text: string
  steps: number
  toolCalls: Array<{ name: string; ok: boolean }>
  usage: ModelSessionUsage
  /** 实际服务的模型(failover 后) */
  model: string
  sessionId: string | null
}

export class AgentPausedError extends Error {
  constructor(agentId: string) {
    super(`Agent「${agentId}」已被管理员熔断暂停,拒绝运行`)
    this.name = 'AgentPausedError'
  }
}

export class AgentBudgetError extends Error {
  constructor(agentId: string, reason: string) {
    super(`Agent「${agentId}」超出每日成本预算:${reason}`)
    this.name = 'AgentBudgetError'
  }
}

/** 模板构造期校验(fail loud):错误模板不许进运行时 */
export function validateAgentDefinition(def: AgentDefinition): void {
  if (!def.id || typeof def.id !== 'string') throw new Error('Agent 模板缺 id')
  if (!def.systemPrompt || typeof def.systemPrompt !== 'string') throw new Error(`Agent「${def.id}」缺 systemPrompt`)
  if (!Array.isArray(def.models) || def.models.length === 0) throw new Error(`Agent「${def.id}」models failover 链为空`)
  for (const route of def.models) {
    if (!route.baseUrl || !route.model) throw new Error(`Agent「${def.id}」模型路由缺 baseUrl/model`)
  }
  if (def.autonomy && !['observe', 'draft', 'act'].includes(def.autonomy)) {
    throw new Error(`Agent「${def.id}」自治等级非法:${def.autonomy}`)
  }
}

function toSchema(fields?: Record<string, JsonSchemaField>): Record<string, unknown> | undefined {
  if (!fields) return undefined
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const [name, field] of Object.entries(fields)) {
    properties[name] = { type: field.type, ...(field.description ? { description: field.description } : {}) }
    if (field.required) required.push(name)
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}) }
}

const AUTONOMY_PROMPT: Record<AgentAutonomy, string> = {
  observe: '你处于【观察模式】:只能调用只读工具;所有写操作工具均不可用,被拒时请直接基于已有信息作答并说明限制。',
  draft: '你处于【草稿模式】:可以调用工具,写操作将转人工审批;被拒绝时请调整方案或给出替代建议。',
  act: '你处于【有限自治模式】:白名单内的写操作工具可直接执行,请谨慎使用并在回复中说明已执行的动作。',
}

/** 成本计数(Automunas 硬上限):按 agent 按日落盘,重启不丢 */
class CostLedger {
  private readonly dir: string
  constructor(stateDir: string, private readonly agentId: string) {
    this.dir = join(stateDir, 'agent-costs', agentId).replaceAll('\\', '/')
  }

  private file(day: string): string {
    return join(this.dir, `${day}.json`).replaceAll('\\', '/')
  }

  load(): { requests: number; inputTokens: number; outputTokens: number } {
    const file = this.file(today())
    if (!existsSync(file)) return { requests: 0, inputTokens: 0, outputTokens: 0 }
    try {
      return { requests: 0, inputTokens: 0, outputTokens: 0, ...JSON.parse(readFileSync(file, 'utf8')) }
    } catch {
      return { requests: 0, inputTokens: 0, outputTokens: 0 }
    }
  }

  add(usage: { requests: number; inputTokens: number; outputTokens: number }): void {
    const prev = this.load()
    const next = {
      requests: prev.requests + usage.requests,
      inputTokens: prev.inputTokens + usage.inputTokens,
      outputTokens: prev.outputTokens + usage.outputTokens,
    }
    mkdirSync(this.dir, { recursive: true })
    writeFileSync(this.file(today()), JSON.stringify(next))
  }
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

export interface AgentRunnerOptions {
  stateDir: string
  logger: Logger
  onEvent: (type: string, payload: unknown) => void
  resolveAgent: (id: string) => AgentDefinition
  sessions: SessionManager
  describeTools: () => AgentToolMeta[]
  /** 内核咽喉点(带 approvalExempt + caller 身份) */
  executeTool: (name: string, params: Record<string, unknown>, ctx: { signal?: AbortSignal; approvalExempt?: boolean; caller?: { agentId: string; depth: number } }) => Promise<ToolResult>
  /** 全局熔断闸(管理员一键暂停所有 AI 调用,Automunas) */
  isPaused?: () => boolean
  /** 测试注入 */
  fetchImpl?: typeof fetch
  retry?: { maxRetries?: number; retryBaseMs?: number }
  /** 自进化:经验积累(跑完记、开跑召回注入);缺省不装配 */
  experience?: ExperienceStore
}

/**
 * Agent 运行时(吸收 OpenClaw pi-embedded-runner 的骨架 + Automunas 模板纪律):
 *  - 声明式模板:AgentDefinition 声明角色/白名单/自治等级/failover 链/预算;
 *  - ReAct 循环:模型 → tool_calls → executeTool 咽喉点(闸门/审批/审计全生效) → 结果回喂;
 *  - 模型 failover 链:主模型失败自动切换备用(OpenClaw model-fallback);
 *  - 成本护栏:每日请求/token 硬上限 + 全局熔断(Automunas);
 *  - 会话双模式:内核会话(rollout 记账)或调用方自带历史(OpenAI 网关无状态)。
 */
export class AgentRunner {
  constructor(private readonly opts: AgentRunnerOptions) {}

  describe(agentId: string): AgentDefinition {
    return this.opts.resolveAgent(agentId)
  }

  async run(req: AgentRunRequest): Promise<AgentRunResult> {
    if (this.opts.isPaused?.()) {
      this.opts.onEvent('agent/paused', { agentId: req.agentId })
      throw new AgentPausedError(req.agentId)
    }
    const def = this.opts.resolveAgent(req.agentId)
    validateAgentDefinition(def)

    // 委派血缘:父预算预检(父子组合 —— 父超限时拒绝委派运行,先于任何模型调用)
    if (req.delegation) {
      const parentDef = this.opts.resolveAgent(req.delegation.parentId)
      const parentSpent = new CostLedger(this.opts.stateDir, parentDef.id).load()
      if (parentDef.budget?.requestsPerDay !== undefined && parentSpent.requests >= parentDef.budget.requestsPerDay) {
        this.opts.onEvent('agent/budget-exceeded', { agentId: parentDef.id, kind: 'requests', spent: parentSpent.requests, limit: parentDef.budget.requestsPerDay, via: 'delegation' })
        throw new AgentBudgetError(parentDef.id, `今日已 ${parentSpent.requests} 次请求,上限 ${parentDef.budget.requestsPerDay}(委派预检)`)
      }
      if (parentDef.budget?.tokensPerDay !== undefined && parentSpent.inputTokens + parentSpent.outputTokens >= parentDef.budget.tokensPerDay) {
        this.opts.onEvent('agent/budget-exceeded', { agentId: parentDef.id, kind: 'tokens', spent: parentSpent.inputTokens + parentSpent.outputTokens, limit: parentDef.budget.tokensPerDay, via: 'delegation' })
        throw new AgentBudgetError(parentDef.id, `今日已消耗 ${parentSpent.inputTokens + parentSpent.outputTokens} tokens,上限 ${parentDef.budget.tokensPerDay}(委派预检)`)
      }
    }

    const ledger = new CostLedger(this.opts.stateDir, def.id)
    const spent = ledger.load()
    if (def.budget?.requestsPerDay !== undefined && spent.requests >= def.budget.requestsPerDay) {
      this.opts.onEvent('agent/budget-exceeded', { agentId: def.id, kind: 'requests', spent: spent.requests, limit: def.budget.requestsPerDay })
      throw new AgentBudgetError(def.id, `今日已 ${spent.requests} 次请求,上限 ${def.budget.requestsPerDay}`)
    }
    if (def.budget?.tokensPerDay !== undefined && spent.inputTokens + spent.outputTokens >= def.budget.tokensPerDay) {
      this.opts.onEvent('agent/budget-exceeded', { agentId: def.id, kind: 'tokens', spent: spent.inputTokens + spent.outputTokens, limit: def.budget.tokensPerDay })
      throw new AgentBudgetError(def.id, `今日已消耗 ${spent.inputTokens + spent.outputTokens} tokens,上限 ${def.budget.tokensPerDay}`)
    }

    const tools = this.visibleTools(def)
    const autonomy = def.autonomy ?? 'draft'
    const system = this.buildSystemPrompt(def, autonomy, req.input ?? '')
    const maxSteps = def.maxSteps ?? 12
    const usage: ModelSessionUsage = { requests: 0, retries: 0, inputTokens: 0, outputTokens: 0 }
    const toolCalls: Array<{ name: string; ok: boolean }> = []
    let steps = 0
    let servedModel = def.models[0].model

    this.opts.onEvent('agent/started', { agentId: def.id, autonomy, toolCount: tools.length, stateless: Boolean(req.history), ...(req.delegation ? { delegatedBy: req.delegation.parentId, depth: req.delegation.depth } : {}) })
    if (req.delegation) {
      this.opts.onEvent('agent/delegated', { parent: req.delegation.parentId, child: def.id, depth: req.delegation.depth })
    }

    // 无状态模式:调用方历史 + 系统;会话模式:内核会话上下文 + 系统,turn 包裹全程
    if (req.history) {
      const result = await this.loop(def, [system, ...req.history], tools, maxSteps, usage, toolCalls, () => steps++, req)
      servedModel = result.model
      this.bill(def, req, usage)
      this.opts.onEvent('agent/finished', { agentId: def.id, steps, toolCalls: toolCalls.length, model: servedModel, ...(req.delegation ? { delegatedBy: req.delegation.parentId } : {}) })
      this.recordExperience(def, req, result.text, toolCalls)
      return { text: result.text, steps, toolCalls, usage, model: servedModel, sessionId: null }
    }

    const sessionId = req.sessionId ?? `agent:${def.id}`
    const session = this.opts.sessions.get(sessionId) ?? this.tryResume(sessionId) ?? this.opts.sessions.create(sessionId)
    const input = req.input ?? ''
    const history: ModelMessage[] = session.context.list().map((item) => ({ role: item.role, content: item.text }))
    const text = await session.turn(input, async (turn) => {
      const result = await this.loop(
        def,
        [system, ...history],
        tools,
        maxSteps,
        usage,
        toolCalls,
        () => {
          steps++
          turn.step('model', { model: servedModel })
        },
        req,
        (name, params, ok) => turn.step('tool', { name, params, ok }),
      )
      servedModel = result.model
      return result.text
    }, { signal: req.signal })
    this.bill(def, req, usage)
    this.opts.onEvent('agent/finished', { agentId: def.id, sessionId, steps, toolCalls: toolCalls.length, model: servedModel, ...(req.delegation ? { delegatedBy: req.delegation.parentId } : {}) })
    this.recordExperience(def, req, String(text), toolCalls)
    return { text: String(text), steps, toolCalls, usage, model: servedModel, sessionId }
  }

  /** 花费记账:本人账本 + 委派父账本(父子组合,子花费计入父日预算) */
  private bill(def: AgentDefinition, req: AgentRunRequest, usage: ModelSessionUsage): void {
    const record = { requests: usage.requests, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }
    new CostLedger(this.opts.stateDir, def.id).add(record)
    if (req.delegation) new CostLedger(this.opts.stateDir, req.delegation.parentId).add(record)
  }

  /** ReAct 主循环:模型 ↔ 工具,直到最终文本回复或步数耗尽 */
  private async loop(
    def: AgentDefinition,
    initialMessages: ModelMessage[],
    tools: ModelToolSpec[],
    maxSteps: number,
    usage: ModelSessionUsage,
    toolCalls: Array<{ name: string; ok: boolean }>,
    onModelCall: () => void,
    req: AgentRunRequest,
    onToolStep?: (name: string, params: Record<string, unknown>, ok: boolean) => void,
  ): Promise<{ text: string; model: string }> {
    const messages = [...initialMessages]
    const autonomy = def.autonomy ?? 'draft'
    for (let step = 0; step < maxSteps; step++) {
      onModelCall()
      const { result, model } = await this.completeWithFailover(def, messages, tools, req)
      usage.requests += 1
      usage.inputTokens += result.usage?.inputTokens ?? Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4)
      usage.outputTokens += result.usage?.outputTokens ?? Math.ceil((result.text?.length ?? 0) / 4)
      if (!result.toolCalls?.length) {
        return { text: result.text, model }
      }
      // 模型请求调用工具:assistant(tool_calls) + 逐个执行 + tool 结果回喂
      messages.push({ role: 'assistant', content: result.text ?? '', toolCalls: result.toolCalls })
      for (const call of result.toolCalls) {
        let params: Record<string, unknown> = {}
        try {
          params = call.function.arguments ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {}
        } catch {
          params = {}
        }
        const outcome = await this.invokeTool(def, autonomy, call.function.name, params, req)
        toolCalls.push({ name: call.function.name, ok: outcome.ok })
        onToolStep?.(call.function.name, params, outcome.ok)
        this.opts.onEvent('agent/tool-call', { agentId: def.id, tool: call.function.name, ok: outcome.ok })
        messages.push({ role: 'tool', content: outcome.text, toolCallId: call.id, toolName: call.function.name })
      }
    }
    // 步数耗尽:以最后状态强制收敛(不再调模型,直接报告)
    throw new Error(`Agent「${def.id}」ReAct 循环超过 ${maxSteps} 步未收敛`)
  }

  /** 单个工具调用:白名单准入 → 自治等级裁决 → 内核咽喉点 */
  private async invokeTool(
    def: AgentDefinition,
    autonomy: AgentAutonomy,
    name: string,
    params: Record<string, unknown>,
    req: AgentRunRequest,
  ): Promise<{ ok: boolean; text: string }> {
    const allowed = def.allowedTools?.some((entry) => name.startsWith(entry.replace(/\*$/, ''))) ?? true
    if (!allowed) {
      return { ok: false, text: `工具「${name}」不在 Agent「${def.id}」的白名单内,禁止调用。` }
    }
    const meta = this.opts.describeTools().find((tool) => tool.name === name)
    if (autonomy === 'observe' && meta?.requiresApproval) {
      return { ok: false, text: `当前为观察模式,写操作工具「${name}」不可用。` }
    }
    try {
      const result = await this.opts.executeTool(name, params, {
        signal: req.signal,
        approvalExempt: autonomy === 'act',
        caller: { agentId: def.id, depth: req.delegation?.depth ?? 0 },
      })
      return { ok: true, text: result.text }
    } catch (error) {
      // 被拦截/审批拒绝/执行失败:回喂模型让它自我修正(fail-loud 留在审计,fail-soft 对模型)
      return { ok: false, text: `工具「${name}」调用失败:${(error as Error).message}` }
    }
  }

  /** failover 链(OpenClaw model-fallback):按序尝试,主模型失败切备用 */
  private async completeWithFailover(
    def: AgentDefinition,
    messages: ModelMessage[],
    tools: ModelToolSpec[],
    req: AgentRunRequest,
  ): Promise<{ result: import('./model-client.ts').ModelResult; model: string }> {
    let lastError: unknown
    for (let i = 0; i < def.models.length; i++) {
      const route = def.models[i]
      try {
        const client = new ModelClient({
          baseUrl: route.baseUrl,
          apiKey: route.apiKey,
          model: route.model,
          fetchImpl: this.opts.fetchImpl,
          ...(this.opts.retry?.maxRetries !== undefined ? { maxRetries: this.opts.retry.maxRetries } : {}),
          ...(this.opts.retry?.retryBaseMs !== undefined ? { retryBaseMs: this.opts.retry.retryBaseMs } : {}),
          onEvent: (type, payload) => this.opts.onEvent(type, payload),
        })
        const result = await client.session().complete(
          {
            messages,
            tools: tools.length ? tools : undefined,
            temperature: def.temperature,
            maxTokens: def.maxTokens,
            signal: req.signal,
          },
          req.onDelta,
        )
        return { result, model: route.model }
      } catch (error) {
        lastError = error
        if (req.signal?.aborted) throw error
        if (i < def.models.length - 1) {
          this.opts.onEvent('agent/failover', { agentId: def.id, from: route.model, to: def.models[i + 1].model, error: String(error) })
          this.opts.logger('warn', `Agent「${def.id}」模型 ${route.model} 失败,切换 ${def.models[i + 1].model}:${String(error)}`)
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError))
  }

  private tryResume(sessionId: string): import('./turn.ts').Session | null {
    try {
      return this.opts.sessions.resume(sessionId)
    } catch {
      return null
    }
  }

  /** 白名单过滤后的模型可见工具 */
  private visibleTools(def: AgentDefinition): ModelToolSpec[] {
    return this.opts
      .describeTools()
      .filter((tool) => def.allowedTools?.some((entry) => tool.name.startsWith(entry.replace(/\*$/, ''))) ?? true)
      .map((tool) => ({
        type: 'function' as const,
        function: {
          name: tool.name,
          description: tool.description,
          ...(tool.parameters ? { parameters: toSchema(tool.parameters) } : {}),
        },
      }))
  }

  private buildSystemPrompt(def: AgentDefinition, autonomy: AgentAutonomy, query?: string): ModelMessage {
    const parts = [def.systemPrompt]
    if (def.skills?.length) parts.push(`可用技能:\n${def.skills.map((skill) => `- ${skill}`).join('\n')}`)
    parts.push(AUTONOMY_PROMPT[autonomy])
    if (def.allowedTools?.length) parts.push(`工具白名单:${def.allowedTools.join('、')}`)
    let content = parts.join('\n\n')
    // 自进化:召回相似历史经验注入提示词
    if (this.opts.experience && query) content = injectExperiences(content, this.opts.experience.recall(query, 3))
    return { role: 'system', content }
  }

  /** 自进化:跑完记录经验(任务/方案/结果/教训);成功才记,v2 补失败分支 */
  private recordExperience(def: AgentDefinition, req: AgentRunRequest, text: string, toolCalls: Array<{ name: string; ok: boolean }>): void {
    if (!this.opts.experience) return
    this.opts.experience.record({
      task: req.input ?? '',
      approach: toolCalls.map((t) => t.name).join(',') || '直接回复',
      result: 'ok',
      lesson: text.slice(0, 200),
      tags: [def.id, def.role ?? ''],
    })
  }
}
