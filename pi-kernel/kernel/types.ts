// pi-kernel 类型契约
// 对标 Cordis 的概念映射:
//   Service → services.define()/get()   生命周期 → plugin.start()/stop()
//   事件 → bus.on()/emit() + use() 中间件   工具 → tools.register() + executeTool()

export type Logger = (level: 'info' | 'warn' | 'error', message: string) => void

export interface JsonSchemaField {
  type: 'string' | 'number' | 'boolean'
  description?: string
  required?: boolean
}

export interface ToolResult {
  text: string
  details?: Record<string, unknown>
}

export interface ToolContext {
  signal?: AbortSignal
  onUpdate?: (text: string) => void
  ui?: ApprovalUI
  /**
   * 审批豁免(agent autonomy: act):声明式 Agent 模板授予的有限自治,
   * 跳过人工确认但仍走闸门/审计;决定以 via:'policy' 留痕,与 mailer 的
   * config 级授权同一哲学。仅限可信装配方(AgentRunner)传入。
   */
  approvalExempt?: boolean
  /**
   * 调用方 agent 身份(AgentRunner 注入,模型不可伪造):agent_delegate 据此执行
   * 一层嵌套刹车与自治单调性校验(v0.7 Agent Mesh)。depth=0 为顶层运行,
   * 委派产生的子运行 depth=1,其工具调用携带该深度即被刹车拒绝。
   */
  caller?: { agentId: string; depth: number }
}

/**
 * 自治等级(吸收 Automunas 权限阶梯,压缩为内核可执行的三档):
 *  - observe:仅免审(读)工具可用,写工具直接拒绝并回喂模型
 *  - draft  :默认档,写工具走审批闸门(人工确认)
 *  - act    :有限自治,白名单内写工具免审批直执行(policy 留痕)
 */
export type AgentAutonomy = 'observe' | 'draft' | 'act'

/** 模型路由(failover 链的一跳):OpenAI 兼容端点 + 模型名 + 密钥 */
export interface AgentModelRoute {
  baseUrl: string
  model: string
  apiKey?: string
}

/**
 * 声明式 Agent 模板(吸收 Automunas 统一 Agent 定义):agent 不再是独立进程,
 * 而是一份可注册、可审计的声明 —— 角色、系统提示、工具白名单、自治等级、
 * 模型 failover 链、成本预算,全部在一处声明(吸收 OpenClaw agents.list)。
 */
export interface AgentDefinition {
  id: string
  /** 一句话角色定位(审计与面板展示用) */
  role?: string
  /** 系统提示词:身份 / 边界 / 风格 */
  systemPrompt: string
  /** 工具白名单(精确名或前缀,如 'crm_');缺省 = 全部已注册工具 */
  allowedTools?: string[]
  /** 自治等级,默认 draft(写操作走审批) */
  autonomy?: AgentAutonomy
  /** 模型 failover 链:按序尝试,首个成功者服务本回合 */
  models: AgentModelRoute[]
  temperature?: number
  maxTokens?: number
  /** ReAct 循环步数上限,默认 12(防失控连环工具调用) */
  maxSteps?: number
  /** 成本护栏(Automunas):每日请求数 / 每日 token 数硬上限,超限拒绝运行 */
  budget?: { requestsPerDay?: number; tokensPerDay?: number }
  /** 提示词附加技能说明(拼进 system prompt 的技能段) */
  skills?: string[]
}

export interface ToolDefinition<P = Record<string, unknown>> {
  name: string
  label?: string
  description: string
  parameters?: Record<string, JsonSchemaField>
  promptSnippet?: string
  requiresApproval?: boolean
  /** Gateway 路由标签:按标签过滤工具可见性(如按店铺/会话隔离),不影响访问控制 */
  tags?: string[]
  execute(params: P, ctx: ToolContext): Promise<ToolResult> | ToolResult
}

export interface CommandContext {
  notify?(message: string, level?: 'info' | 'success' | 'error'): void
}

export interface CommandDefinition {
  description?: string
  handler(args: string, ctx?: CommandContext): Promise<void> | void
}

export interface ApprovalUI {
  confirm(title: string, message: string): Promise<boolean>
}

export interface ApprovalAuditEntry {
  time: string
  tool: string
  inputSummary: string
  approved: boolean
  via: 'user' | 'auto' | 'policy'
  reason?: string
}

// [v2.0.0] ServiceDefinition(Cordis 服务契约)已随微内核移除 —— durable 服务面 = Harness。


export interface ScheduleOptions {
  name: string
  cron: string
  /** 相对 UTC 的分钟偏移,默认取本机时区 */
  utcOffsetMin?: number
  /** 单次运行超时(毫秒),默认 10 分钟 */
  timeoutMs?: number
  /** 漏跑策略:once=补跑最近一次(默认) / none=跳过 / all=逐个补跑 */
  catchUp?: 'once' | 'none' | 'all'
  /** 是否启用,默认 true;停用的任务注册但不调度 */
  enabled?: boolean
  /** 到期时间(毫秒时间戳或 ISO 字符串),过期后不再调度 */
  until?: number | string
  /** 触发抖动上限(毫秒):nextDue = cron 时刻 + [0, jitterMs) 随机偏移,防同刻雪崩 */
  jitterMs?: number
}

export interface TaskRunContext {
  name: string
  dueAt: Date
  signal: AbortSignal
  triggeredBy: 'cron' | 'catchup' | 'manual' | 'webhook'
  /** 本次运行的产物归档目录(内核配置 runsDir 时提供),handler 可往里写文件 */
  runDir?: string
  /** 触发方携带的负载(webhook 请求体等) */
  payload?: unknown
}

export interface KernelIntrospection {
  executeTool(name: string, params?: Record<string, unknown>, toolCtx?: ToolContext): Promise<ToolResult>
  /** 内核生命周期状态:created / starting / running / stopped */
  readonly state: string
  /** 工具元数据只读视图(web-console 等投影用,不含执行体) */
  describeTools(): Array<{ name: string; label?: string; description: string; requiresApproval?: boolean; tags?: string[]; parameters?: Record<string, JsonSchemaField> }>
  /** 命令元数据只读视图 */
  describeCommands(): Array<{ name: string; description?: string }>
}

// [v2.0.0] KernelContext / KernelPlugin(Cordis 契约)已随微内核移除 —— 见 ADR 0002;
// durable 扩展契约 = @earendil-works/pi-durable 的 defineExtension/defineTool。

/** tools/pre-execute 的 bail 裁决载荷;监听器返回 blocked 置位的对象即短路拦截,ask 置位则转审批 */
export interface ToolExecution {
  name: string
  params: Record<string, unknown>
  blocked?: boolean
  /** 声明式策略(execpolicy)要求人工确认:内核据此转入审批闸门 */
  ask?: boolean
  reason?: string
}

export class ToolBlockedError extends Error {
  constructor(
    public readonly toolName: string,
    public readonly reason: string,
  ) {
    super(`工具「${toolName}」被拦截:${reason}`)
    this.name = 'ToolBlockedError'
  }
}

export class KernelStateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'KernelStateError'
  }
}
