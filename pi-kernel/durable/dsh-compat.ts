// durable/dsh-compat.ts — DSH 插件运行时(兼容层):让 DSH 形状(Cordis ctx 风格)的第三方 .mjs 插件
// 装进 pi-kernel 会话,热装即生效(不重启)。
// 桥接映射(mockCtx 实证的宿主 API 形状 → pi-durable 原语):
//   ctx.tools.register({name,description,parameters,execute,write?}) → defineTool(parameters→Type.Object) + writeTools 名单
//   ctx.systemPrompt.section({name,text})             → defineExtension sections
//   ctx.webServer.register(route)                      → 记录(宿主可接控制台路由)
//   ctx.effect(fn)                                     → 清理列表(dispose 时调)
//   ctx.inject(deps, cb)                               → 预置 deps 后回调
// 未桥接的宿主 API:如实列为不支持(该插件不兼容)。write:true 的工具由装配方接审批闸门。

import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import { Type, type TSchema } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

export interface DshCompatResult {
  readonly name: string
  readonly extension: Extension
  /** write:true 的工具名单(装配方据此接 autonomy writeTools/审批闸门) */
  readonly writeTools: string[]
  readonly sections: Array<{ name: string; text: string }>
  readonly webRoutes: Array<{ path: string; kind?: string }>
  dispose(): void
  readonly unsupported: string[]
}

/** DSH parameters 形状 { prop:{type,required,description?} } → Type.Object */
function toTypeObject(parameters: Record<string, { type?: string; required?: boolean; description?: string }> | undefined): TSchema {
  const props: Record<string, TSchema> = {}
  for (const [k, d] of Object.entries(parameters ?? {})) {
    const t = (d?.type ?? 'string').toLowerCase()
    const s = t === 'number' ? Type.Number() : t === 'boolean' ? Type.Boolean() : Type.String()
    props[k] = d?.description ? { ...s, description: d.description } : s
  }
  return Type.Object(props)
}

/** 加载一个 DSH 形状插件(.mjs,导出 name/apply/inject)并桥接为 pi-kernel 扩展 */
export async function loadDshPlugin(pluginPath: string, config: Record<string, unknown> = {}): Promise<DshCompatResult> {
  if (!existsSync(pluginPath)) throw new Error(`插件文件不存在:${pluginPath}`)
  const mod = (await import(pathToFileURL(pluginPath).href)) as {
    name?: string
    apply?: (ctx: unknown, config: unknown) => unknown | Promise<unknown>
    inject?: string[]
  }
  if (typeof mod.apply !== 'function') throw new Error('插件缺 apply(ctx, config)')

  const registered: Array<{ name: string; write: boolean; def: { name: string; description?: string; parameters?: Record<string, { type?: string; required?: boolean }>; execute: (args?: Record<string, unknown>) => Promise<{ text: string; details?: unknown }> | { text: string; details?: unknown } } }> = []
  const sections: Array<{ name: string; text: string }> = []
  const webRoutes: Array<{ path: string; kind?: string }> = []
  const disposables: Array<() => void> = []
  const unsupported: string[] = []

  const ctx = {
    tools: {
      register: (tool: { name: string; description?: string; parameters?: Record<string, { type?: string; required?: boolean }>; execute: (args?: Record<string, unknown>) => Promise<{ text: string; details?: unknown }> | { text: string; details?: unknown }; write?: boolean }) => {
        if (!tool?.name || typeof tool.execute !== 'function') throw new Error('工具注册缺 name/execute')
        registered.push({ name: tool.name, write: tool.write === true, def: tool })
      },
    },
    systemPrompt: { section: (entry: { name: string; text: string }) => sections.push({ name: entry?.name ?? 'section', text: String(entry?.text ?? '') }) },
    webServer: { register: (route: { path: string; kind?: string }) => webRoutes.push({ path: route?.path ?? '/', kind: route?.kind }) },
    logger: () => {},
    effect: (fn: () => () => void) => disposables.push(fn()),
    inject: (deps: string[], callback: (provided: Record<string, unknown>) => void) => {
      // 已知 deps 就地预置;未知 deps 记入 unsupported(如实)
      const provided: Record<string, unknown> = {}
      for (const d of deps ?? []) {
        if (d === 'tools') provided.tools = ctx.tools
        else if (d === 'systemPrompt') provided.systemPrompt = ctx.systemPrompt
        else if (d === 'webServer') provided.webServer = ctx.webServer
        else unsupported.push(`inject:${d}`)
        callback(provided)
      }
    },
  }
  const ctxWithUnsupported = ctx as typeof ctx & { _unsupported: string[] }
  void ctxWithUnsupported

  // inject 元数据处理:已知 deps 预置;未知 deps 如实列入 unsupported
  for (const d of mod.inject ?? []) {
    if (d !== 'tools' && d !== 'systemPrompt' && d !== 'webServer') unsupported.push(`inject:${d}`)
  }

  await mod.apply(ctx as unknown, config)

  // 转换为 defineTool(回包形状 {text} → {output:[{type:'text',text}]})
  const tools = registered.map((r) =>
    defineTool({
      name: r.name,
      description: r.def.description ?? r.name,
      parameters: toTypeObject(r.def.parameters),
      execute: async (args) => {
        const out = await r.def.execute(args as Record<string, unknown> | undefined)
        return { output: [{ type: 'text' as const, text: out.text }] }
      },
    }),
  )

  const extension = defineExtension({
    name: mod.name ?? pluginPath.split(/[\\/]/).pop() ?? 'dsh-plugin',
    ...(sections.length ? {} : {}),
    ...(tools.length || sections.length ? { tools, ...(sections.length ? {} : {}) } : {}),
    ...(sections.length ? { prompts: sections.map((s) => ({ name: s.name, text: s.text })) } : {}),
  } as Parameters<typeof defineExtension>[0])

  return {
    name: mod.name ?? 'dsh-plugin',
    extension,
    writeTools: registered.filter((r) => r.write).map((r) => r.name),
    sections,
    webRoutes,
    dispose: () => {
      for (const d of disposables) {
        try {
          d()
        } catch {
          /* 清理失败不阻断 */
        }
      }
    },
    unsupported,
  }
}
