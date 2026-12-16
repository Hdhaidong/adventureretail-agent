// durable/sandbox-provider.ts — 沙箱供应商抽象(对齐 OpenWork sandbox*,最薄一刀)。
// SandboxProvider = 「在隔离环境里跑一条命令」的统一契约;bash 工具经此执行,天然接审批治理。
// 实现:
//   local  —— 本机子进程(cwd=工作区,输出经临时文件,超时强杀;现状平移);
//   docker —— docker run --rm 挂载工作区(隔离文件系统;docker 不可用时报错不伪装)。
// 零业务:命令内容由调用方定义;越界防护仍由 coding-tools 的路径监狱负责(cwd 锚定)。

import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

export interface SandboxRunOptions {
  command: string
  cwd: string
  timeoutMs?: number
  /** 追加环境变量(基础环境之上) */
  env?: Record<string, string>
}

export interface SandboxRunResult {
  exit: number | null
  stdout: string
  stderr: string
  timedOut?: boolean
}

export interface SandboxProvider {
  readonly kind: 'local' | 'docker'
  run(options: SandboxRunOptions): Promise<SandboxRunResult>
}

const DEFAULT_TIMEOUT = 30_000
const MAX_TIMEOUT = 120_000

/** 收集输出:子进程 stdout/stderr 重定向到临时文件(受限环境无管道),结束后读回 */
function captureFiles(): { stdoutFile: string; stderrFile: string; fds: number[] } {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const stdoutFile = join(tmpdir(), `sandbox-out-${stamp}.log`)
  const stderrFile = join(tmpdir(), `sandbox-err-${stamp}.log`)
  const fds = [openSync(stdoutFile, 'w'), openSync(stderrFile, 'w')]
  return { stdoutFile, stderrFile, fds }
}

function readBack(files: { stdoutFile: string; stderrFile: string; fds: number[] }): { stdout: string; stderr: string } {
  const [outFd, errFd] = files.fds
  closeSync(outFd)
  closeSync(errFd)
  const stdout = existsSync(files.stdoutFile) ? readFileSync(files.stdoutFile, 'utf8') : ''
  const stderr = existsSync(files.stderrFile) ? readFileSync(files.stderrFile, 'utf8') : ''
  try {
    rmSync(files.stdoutFile, { force: true })
    rmSync(files.stderrFile, { force: true })
  } catch {
    /* 清理失败不阻断 */
  }
  return { stdout, stderr }
}

/** 本机供应商:现状平移(shell 解析,cwd=工作区) */
export class LocalSandboxProvider implements SandboxProvider {
  readonly kind = 'local' as const

  run(options: SandboxRunOptions): Promise<SandboxRunResult> {
    const timeout = Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT, MAX_TIMEOUT)
    const files = captureFiles()
    return new Promise((resolve, reject) => {
      const [outFd, errFd] = files.fds
      const child = spawn(options.command, {
        shell: true,
        cwd: options.cwd,
        stdio: ['ignore', outFd, errFd],
        timeout,
        windowsHide: true,
        ...(options.env ? { env: { ...process.env, ...options.env } } : {}),
      })
      child.on('close', (code, signal) => {
        const { stdout, stderr } = readBack(files)
        resolve({ exit: code, stdout, stderr, timedOut: signal === 'SIGTERM' })
      })
      child.on('error', (error) => {
        readBack(files)
        reject(new Error(`沙箱(local)执行失败:${error.message}`))
      })
    })
  }
}

/** Docker 供应商:docker run --rm 挂载工作区(需要宿主已装 docker;不可用时报错不伪装) */
export class DockerSandboxProvider implements SandboxProvider {
  readonly kind = 'docker' as const

  constructor(
    private readonly image: string = 'node:22-alpine',
    private readonly workdir: string = '/workspace',
  ) {}

  run(options: SandboxRunOptions): Promise<SandboxRunResult> {
    const timeout = Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT, MAX_TIMEOUT)
    const files = captureFiles()
    // 工作区挂载为容器内 /workspace;shell -c 执行命令
    const dockerCmd = [
      'docker run --rm',
      '-v', `"${options.cwd}:${this.workdir}"`,
      '-w', this.workdir,
      ...(options.env ? Object.entries(options.env).map(([k, v]) => ['-e', `"${k}=${v}"`]).flat() : []),
      this.image,
      'sh -c', `"${options.command.replaceAll('"', '\\"')}"`,
    ].join(' ')
    return new Promise((resolve, reject) => {
      const [outFd, errFd] = files.fds
      const child = spawn(dockerCmd, {
        shell: true,
        stdio: ['ignore', outFd, errFd],
        timeout,
        windowsHide: true,
      })
      child.on('close', (code, signal) => {
        const { stdout, stderr } = readBack(files)
        if (code !== 0 && stderr.includes('docker')) {
          reject(new Error(`沙箱(docker)不可用:${stderr.slice(0, 300)}`))
          return
        }
        resolve({ exit: code, stdout, stderr, timedOut: signal === 'SIGTERM' })
      })
      child.on('error', (error) => {
        readBack(files)
        reject(new Error(`沙箱(docker)执行失败:${error.message}`))
      })
    })
  }
}

/** 供应商解析:'local' | 'docker' | 直接给实例 */
export function resolveSandboxProvider(spec: SandboxProvider | 'local' | 'docker' = 'local'): SandboxProvider {
  if (typeof spec === 'string') {
    return spec === 'docker' ? new DockerSandboxProvider() : new LocalSandboxProvider()
  }
  return spec
}
