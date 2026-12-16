// durable/session-roots.ts — 会话级沙箱授权分级(P3:对齐 OpenWorker coworker.roots 一族)。
// 实证依据(REA on OpenWorker,shipped-artifact + runtime-evidence,非反编译):
//   - PYZ TOC 明文模块名:coworker.roots / coworker.permissions / coworker.readonly / coworker.overrides;
//   - uvicorn 运行日志路由表:GET /v1/sessions/{id}/roots → HTTP/1.1 200 OK(会话可用根目录集投影);
//   - WS 工作根:?workspace=E:\{session_id} —— 每会话独立根目录,会话之间互不越界(沙箱即会话边界)。
// 设计决策:
//   - 会话根集 = 隐式 workspace 根(每会话一个,宿主注入落点;缺省 <stateDir>/workspace/<sessionId>)
//     + 显式 extra 根(宿主/UI 授权追加);访问级别两级 read | write(最小权限)。
//     workspace 根缺省 read|write,可经 setWorkspaceAccess 降级为 read(对齐 coworker.readonly
//     语义:整根只读);extra 根按授权时声明级别。
//   - 访问判定 check(sessionId, path):路径归一化(反斜杠→正斜杠、折叠重复斜杠、去尾斜杠)
//     + 最长前缀匹配(更具体的根覆盖更宽的根,对齐 coworker.overrides 语义);
//     命中返回 { root, access },越界 = null(底座只回答可用性,越界处置由宿主)。
//   - 事件流 append-only 落 roots.jsonl(root.granted / root.revoked / root.workspace_access),
//     重启逐行回读重建;半行(并发写入)/坏行跳过不阻断启动(对齐 draft-gate/task-queue 容错范式)。
//     workspace 根为派生量(确定性),不落盘;只有显式授权与级别变更落事件。
//   - 扩权红线(与 PK-1 审批闸门同向):extra 根 grant/revoke、workspace 只读降级 setWorkspaceAccess
//     仅宿主/UI 可写,不作模型工具 —— AI 不得自行扩权。模型工具仅 roots_list(查看)/
//     roots_check(路径可用性判定)两个只读工具(对齐 coworker.permissions 分级查询)。
//   - 底座零业务红线:根目录落点与 extra 根内容全部由宿主注入,底座只做分级 + 持久化 + 判定。

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

/** workspace = 会话工作根(隐式,每会话一个);extra = 额外授权根(显式追加) */
export type RootOrigin = 'workspace' | 'extra'
/** 访问级别:read 只读 / write 读写(最小权限,缺省只读由宿主决定) */
export type RootAccess = 'read' | 'write'

export interface SessionRoot {
  /** 根目录路径(归一化:反斜杠 → 正斜杠,去尾斜杠) */
  path: string
  origin: RootOrigin
  access: RootAccess
  grantedAt: number
  /** 授权人(host/ui/system);AI 不得自行扩权 */
  grantedBy: string
}

export type SessionRootEvent =
  | { time: number; kind: 'root.granted'; sessionId: string; root: SessionRoot }
  | { time: number; kind: 'root.revoked'; sessionId: string; path: string; by: string }
  | { time: number; kind: 'root.workspace_access'; sessionId: string; access: RootAccess; by: string }

export interface SessionRootsOptions {
  stateDir: string
  /** 会话工作根落点(宿主注入,如 OpenWorker 的 E:\{session_id});
   *  缺省 <stateDir>/workspace/<sessionId>(每会话独立根,互不越界) */
  workspaceRoot?: (sessionId: string) => string
  /** 事件回调(每次落盘后触发;SSE 桥接用),抛错不影响主流程 */
  onEvent?: (event: SessionRootEvent) => void
}

export interface SessionRootsService {
  /** 会话根集(workspace 隐式 + extra 显式),workspace 置首 */
  list(sessionId: string): SessionRoot[]
  /** 授权额外根(仅宿主/UI;AI 不得自行扩权);同路径重复授权幂等更新 access */
  grant(sessionId: string, path: string, access: RootAccess, by: string): SessionRoot
  /** 撤销额外根(workspace 根不可撤);返回是否命中 */
  revoke(sessionId: string, path: string, by: string): boolean
  /** 会话 workspace 访问级别(coworker.readonly 语义);缺省 write */
  workspaceAccess(sessionId: string): RootAccess
  /** 设置 workspace 访问级别(仅宿主/UI);降级为 read 即整根只读 */
  setWorkspaceAccess(sessionId: string, access: RootAccess, by: string): SessionRoot
  /** 路径可用性判定:最长前缀命中 → { root, access };越界 = null */
  check(sessionId: string, path: string): { root: SessionRoot; access: RootAccess } | null
  /** 模型工具集(roots_list / roots_check,只读);扩权写不在此(宿主红线) */
  readonly extension: Extension
}

const DEFAULT_SESSION = 'default'
const ACCESSES = new Set<RootAccess>(['read', 'write'])
const ACCESS_LABEL: Record<RootAccess, string> = { read: 'ro', write: 'rw' }

// ---------------------------------------------------------------------------
// 路径归一化与包含判定
// ---------------------------------------------------------------------------

/** 反斜杠 → 正斜杠、折叠重复斜杠、去尾斜杠(根 '/' 保留) */
function normalizePath(raw: string): string {
  let s = String(raw).trim().replaceAll('\\', '/').replace(/\/+/g, '/')
  if (s.length > 1 && s.endsWith('/')) s = s.replace(/\/+$/, '')
  return s
}

/** 大小写不敏感包含判定(Windows 文件系统语义);child === parent 或 child 位于 parent 之下 */
function within(parent: string, child: string): boolean {
  const p = parent.toLowerCase()
  const c = child.toLowerCase()
  return c === p || c.startsWith(p.endsWith('/') ? p : `${p}/`)
}

function assertAccess(access: RootAccess): void {
  if (!ACCESSES.has(access)) throw new Error(`访问级别非法:${String(access)}(仅 read/write)`)
}

// ---------------------------------------------------------------------------
// 主闭包
// ---------------------------------------------------------------------------

export function createSessionRoots(opts: SessionRootsOptions): SessionRootsService {
  const file = join(opts.stateDir, 'roots.jsonl').replaceAll('\\', '/')

  /** sessionId → (归一化路径 → extra 根) */
  const extras = new Map<string, Map<string, SessionRoot>>()
  /** sessionId → workspace 访问级别(缺省 write) */
  const workspaceAccessMap = new Map<string, RootAccess>()

  function append(event: SessionRootEvent): void {
    try {
      mkdirSync(dirname(file), { recursive: true })
      appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // 落盘失败不阻断内存状态(对齐 draft-gate/task-queue 容错)
    }
  }

  function emit(event: SessionRootEvent): void {
    append(event)
    try {
      opts.onEvent?.(event)
    } catch {
      // SSE 桥接失败不阻断主流程(fail open)
    }
  }

  function workspacePath(sessionId: string): string {
    const raw = opts.workspaceRoot ? opts.workspaceRoot(sessionId) : join(opts.stateDir, 'workspace', sessionId)
    return normalizePath(raw)
  }

  function workspaceRoot(sessionId: string): SessionRoot {
    return {
      path: workspacePath(sessionId),
      origin: 'workspace',
      access: workspaceAccessMap.get(sessionId) ?? 'write',
      grantedAt: 0,
      grantedBy: 'system',
    }
  }

  function list(sessionId: string): SessionRoot[] {
    const out: SessionRoot[] = [workspaceRoot(sessionId)]
    const m = extras.get(sessionId)
    if (m) out.push(...m.values())
    return out
  }

  function grant(sessionId: string, path: string, access: RootAccess, by: string): SessionRoot {
    const p = normalizePath(path)
    if (p.length === 0) throw new Error('授权根路径不能为空(path)')
    assertAccess(access)
    const root: SessionRoot = { path: p, origin: 'extra', access, grantedAt: Date.now(), grantedBy: by }
    let m = extras.get(sessionId)
    if (!m) {
      m = new Map<string, SessionRoot>()
      extras.set(sessionId, m)
    }
    m.set(p, root)
    emit({ time: root.grantedAt, kind: 'root.granted', sessionId, root })
    return root
  }

  function revoke(sessionId: string, path: string, by: string): boolean {
    const p = normalizePath(path)
    const m = extras.get(sessionId)
    if (!m || !m.has(p)) return false
    m.delete(p)
    emit({ time: Date.now(), kind: 'root.revoked', sessionId, path: p, by })
    return true
  }

  function workspaceAccess(sessionId: string): RootAccess {
    return workspaceAccessMap.get(sessionId) ?? 'write'
  }

  function setWorkspaceAccess(sessionId: string, access: RootAccess, by: string): SessionRoot {
    assertAccess(access)
    workspaceAccessMap.set(sessionId, access)
    emit({ time: Date.now(), kind: 'root.workspace_access', sessionId, access, by })
    return workspaceRoot(sessionId)
  }

  /** 最长前缀命中(更具体的根覆盖更宽的根,对齐 coworker.overrides 语义) */
  function check(sessionId: string, path: string): { root: SessionRoot; access: RootAccess } | null {
    const p = normalizePath(path)
    if (p.length === 0) return null
    let best: { root: SessionRoot; access: RootAccess } | null = null
    let bestLen = -1
    for (const root of list(sessionId)) {
      if (within(root.path, p) && root.path.length > bestLen) {
        bestLen = root.path.length
        best = { root, access: root.access }
      }
    }
    return best
  }

  // 重启回读:extra 授权与 workspace 级别逐行重建;半行/坏行跳过;整文件读失败按空启动
  if (existsSync(file)) {
    try {
      const lines = readFileSync(file, 'utf8').split('\n')
      for (const line of lines) {
        if (line.trim().length === 0) continue
        try {
          const event = JSON.parse(line) as SessionRootEvent
          if (event?.kind === 'root.granted' && event.root?.path) {
            let m = extras.get(event.sessionId)
            if (!m) {
              m = new Map<string, SessionRoot>()
              extras.set(event.sessionId, m)
            }
            m.set(event.root.path, event.root)
          } else if (event?.kind === 'root.revoked' && event.sessionId && event.path) {
            extras.get(event.sessionId)?.delete(event.path)
          } else if (event?.kind === 'root.workspace_access' && event.sessionId) {
            workspaceAccessMap.set(event.sessionId, event.access)
          }
        } catch {
          // 半行(并发写入)跳过
        }
      }
    } catch {
      // 整文件读失败按空启动(不阻断)
    }
  }

  // -------------------------------------------------------------------------
  // 模型工具(P3):只读 —— roots_list 查看根集 / roots_check 路径可用性判定
  // 扩权写(grant/revoke/setWorkspaceAccess)仅宿主/UI,不作模型工具(AI 不得自行扩权)
  // -------------------------------------------------------------------------

  const rootsListTool = defineTool({
    name: 'roots_list',
    description:
      '查看当前会话的沙箱根目录集:workspace(会话工作根)+ 已授权的额外根(extra),各含访问级别(read/write)。',
    parameters: Type.Object({
      sessionId: Type.Optional(Type.String({ description: '会话标识(省略 = default)' })),
    }),
    async execute(args) {
      const sessionId = args.sessionId ?? DEFAULT_SESSION
      const roots = list(sessionId)
      const lines = roots.map(
        (r) => `${r.origin === 'workspace' ? '[W]' : '[+]'} ${ACCESS_LABEL[r.access]} ${r.path}`,
      )
      return {
        output: [{ type: 'text', text: [`会话 ${sessionId} 沙箱根(共 ${roots.length} 个):`, ...lines].join('\n') }],
      }
    },
  })

  const rootsCheckTool = defineTool({
    name: 'roots_check',
    description:
      '判定某路径在当前会话沙箱内的可用性:返回命中的根与访问级别(read/write);越界(不在任何根内)返回越界。',
    parameters: Type.Object({
      path: Type.String({ description: '待判定路径(绝对或相对)' }),
      sessionId: Type.Optional(Type.String({ description: '会话标识(省略 = default)' })),
    }),
    async execute(args) {
      const sessionId = args.sessionId ?? DEFAULT_SESSION
      try {
        const hit = check(sessionId, args.path)
        if (!hit) {
          return { output: [{ type: 'text', text: `越界:${normalizePath(args.path)} 不在会话沙箱任何根内` }] }
        }
        return {
          output: [
            {
              type: 'text',
              text: `${ACCESS_LABEL[hit.access]}(${hit.access})命中根 ${hit.root.path}(${hit.root.origin === 'workspace' ? 'workspace' : 'extra'})`,
            },
          ],
        }
      } catch (error) {
        return {
          output: [{ type: 'text', text: `判定失败:${error instanceof Error ? error.message : String(error)}` }],
        }
      }
    },
  })

  const extension = defineExtension({
    name: 'session-roots',
    tools: [rootsListTool, rootsCheckTool],
  })

  return {
    list,
    grant,
    revoke,
    workspaceAccess,
    setWorkspaceAccess,
    check,
    extension,
  }
}
