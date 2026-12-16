// durable/coding-tools.ts — 编码/执行工具链(bash / file_read / file_write / file_edit)。
// 对齐 Cowork 类产品(OpenWork/opencode)的基础能力,但治理走自家审批闸门(差异化):
//   - 路径监狱:全部路径 resolve 后必须在 workspaceRoot 内,防逃逸;
//   - bash:cwd 固定 workspaceRoot,超时强杀,输出经临时文件捕获(避开管道限制)+ 截断;
//   - 写操作(bash/file_write/file_edit)经 ApprovalGate.check 前置裁决(无 UI headless 默认拒绝),
//     并在工厂期 gate.require 登记;file_read 只读免审。
// 零业务:工具只做机制,不解释命令/文件内容。

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve, sep } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import type { ApprovalGate } from '../extensions/approval-audit.ts'
import { resolveSandboxProvider, type SandboxProvider, type SandboxRunResult } from './sandbox-provider.ts'

export interface CodingToolsOptions {
  /** 工作区根:所有文件路径的监狱边界;bash 的 cwd */
  workspaceRoot: string
  /** 审批闸门:提供则写操作前置裁决;缺省 = 不设防(仅建议测试环境) */
  gate?: ApprovalGate
  /** bash 默认超时毫秒(缺省 30000,上限 120000) */
  bashTimeoutMs?: number
  /** 输出/文件读取截断上限(缺省 10000 字符) */
  maxChars?: number
  /** 沙箱供应商:'local'(缺省,本机执行)| 'docker'(容器隔离)| 自定义实例 */
  sandbox?: SandboxProvider | 'local' | 'docker'
}

const WRITE_TOOLS = ['bash', 'file_write', 'file_edit'] as const

/** 路径监狱:相对路径锚定 workspaceRoot;绝对路径必须落在 workspaceRoot 内 */
function jailed(workspaceRoot: string, p: string): string {
  const root = resolve(workspaceRoot)
  const full = isAbsolute(p) ? resolve(p) : resolve(root, p)
  if (full !== root && !full.startsWith(root + sep)) {
    throw new Error(`路径越界(须在工作区 ${root} 内):${p}`)
  }
  return full
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n…(截断,共 ${text.length} 字符)` : text
}

/** 统一 diff(替换点前后各 2 行上下文;Codex apply_patch 预览语义的轻量版) */
function unifiedDiff(raw: string, next: string, idx: number, oldLen: number, newLen: number): string {
  const ctx = 2
  const before = raw.slice(Math.max(0, idx - 2000), idx)
  const after = next.slice(idx + newLen, idx + newLen + 2000)
  const ctxBefore = before.split('\n').slice(-(ctx + 1), -1)
  const ctxAfter = after.split('\n').slice(1, ctx + 1)
  const oldLines = raw.slice(idx, idx + oldLen).split('\n')
  const newLines = next.slice(idx, idx + newLen).split('\n')
  const lines: string[] = ['@@ 编辑区 @@']
  for (const l of ctxBefore) lines.push(`  ${l}`)
  for (const l of oldLines) lines.push(`- ${l}`)
  for (const l of newLines) lines.push(`+ ${l}`)
  for (const l of ctxAfter) lines.push(`  ${l}`)
  return lines.join('\n')
}

export interface CodingToolsService {
  readonly extension: Extension
  /** 需审批的工具名(装配方据此接 autonomy writeTools) */
  readonly writeTools: readonly string[]
  readonly workspaceRoot: string
}

export function createCodingTools(opts: CodingToolsOptions): CodingToolsService {
  const root = resolve(opts.workspaceRoot)
  const maxChars = opts.maxChars ?? 10_000
  const bashTimeout = Math.min(opts.bashTimeoutMs ?? 30_000, 120_000)
  const gate = opts.gate
  const provider = resolveSandboxProvider(opts.sandbox ?? 'local')

  if (gate) {
    gate.require('bash', { reason: '执行命令为写操作(进程/文件副作用),需人工确认。' })
    gate.require('file_write', { reason: '写文件为写操作,需人工确认。' })
    gate.require('file_edit', { reason: '改文件为写操作,需人工确认。' })
  }

  /** 写操作前置裁决:走升级协议(首次拒绝带机器可读提示,原样重试才弹人工确认) */
  async function guard(tool: string, input: Record<string, unknown>): Promise<void> {
    if (!gate) return
    const decision = await gate.checkWithEscalation({ tool, input })
    if (!decision.approved) {
      const hint = decision.escalationHint ? ` ${decision.escalationHint}` : ''
      throw new Error(`审批拒绝(${decision.via}):${decision.reason ?? '写操作需人工确认'}${hint}`)
    }
  }

  const fileRead = defineTool({
    name: 'file_read',
    description: '读工作区内文本文件(只读免审;offset/limit 按行取)',
    parameters: Type.Object({
      path: Type.String({ description: '工作区内相对路径(或绝对路径,须在工作区内)' }),
      offset: Type.Optional(Type.Number({ description: '起始行(1 起)' })),
      limit: Type.Optional(Type.Number({ description: '行数上限' })),
    }),
    execute: async (args) => {
      const full = jailed(root, args.path)
      if (!existsSync(full)) throw new Error(`文件不存在:${args.path}`)
      const raw = readFileSync(full, 'utf8')
      const lines = raw.split('\n')
      const start = Math.max(0, (args.offset ?? 1) - 1)
      const end = Math.min(lines.length, start + (args.limit ?? lines.length))
      const text = lines.slice(start, end).join('\n')
      return { output: [{ type: 'text' as const, text: truncate(`[${args.path} 共 ${lines.length} 行]\n${text}`, maxChars) }] }
    },
  })

  const fileWrite = defineTool({
    name: 'file_write',
    description: '写工作区内文本文件(写操作,过审批闸门;目录自动创建)',
    parameters: Type.Object({
      path: Type.String(),
      content: Type.String(),
    }),
    execute: async (args) => {
      await guard('file_write', args)
      const full = jailed(root, args.path)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, args.content, 'utf8')
      return { output: [{ type: 'text' as const, text: `已写入 ${args.path}(${args.content.length} 字符)` }] }
    },
  })

  const fileEdit = defineTool({
    name: 'file_edit',
    description: '编辑工作区内文本文件(oldString → newString 精确替换;写操作,过审批闸门)',
    parameters: Type.Object({
      path: Type.String(),
      oldString: Type.String(),
      newString: Type.String(),
      replaceAll: Type.Optional(Type.Boolean()),
    }),
    execute: async (args) => {
      await guard('file_edit', args)
      const full = jailed(root, args.path)
      if (!existsSync(full)) throw new Error(`文件不存在:${args.path}`)
      const raw = readFileSync(full, 'utf8')
      const count = raw.split(args.oldString).length - 1
      if (count === 0) throw new Error(`oldString 未命中:${args.path}`)
      const next = args.replaceAll === true ? raw.split(args.oldString).join(args.newString) : raw.replace(args.oldString, args.newString)
      // diff 预览(Codex apply_patch 语义吸收):第一处替换的统一 diff(前后各 2 行上下文)
      const idx = raw.indexOf(args.oldString)
      const diff = unifiedDiff(raw, next, idx, args.oldString.length, args.newString.length)
      writeFileSync(full, next, 'utf8')
      return {
        output: [
          {
            type: 'text' as const,
            text: `已编辑 ${args.path}(替换 ${args.replaceAll === true ? count : 1} 处)\n${diff}`,
          },
        ],
      }
    },
  })

  const bash = defineTool({
    name: 'bash',
    description: '在工作区内执行命令(写操作,过审批闸门;cwd=工作区;超时强杀;输出截断)',
    parameters: Type.Object({
      command: Type.String(),
      timeoutMs: Type.Optional(Type.Number({ description: '超时毫秒(上限 120000)' })),
    }),
    execute: async (args) => {
      await guard('bash', args)
      const timeout = Math.min(args.timeoutMs ?? bashTimeout, 120_000)
      try {
        // 执行经沙箱供应商(local=本机 / docker=容器隔离);输出捕获/超时在 provider 内统一处理
        const result: SandboxRunResult = await provider.run({ command: args.command, cwd: root, timeoutMs: timeout })
        const text = `${result.stdout}${result.stderr}`
        return { output: [{ type: 'text' as const, text: truncate(`[exit ${result.exit ?? '?'}${result.timedOut ? ' 超时' : ''}]\n${text}`, maxChars) }] }
      } catch (error) {
        // 受限环境(如沙箱禁子进程)如实上报,不伪装成功
        throw new Error(`bash 执行失败:${error instanceof Error ? error.message : String(error)}`)
      }
    },
  })

  const extension = defineExtension({ name: 'coding-tools', tools: [fileRead, fileWrite, fileEdit, bash] })

  return { extension, writeTools: WRITE_TOOLS, workspaceRoot: root }
}
