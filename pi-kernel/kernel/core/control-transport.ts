// kernel/core/control-transport.ts — P0-② 传输层：把 ControlRpc 接到 stdin/stdout 的 JSONL 循环。
// 每行一个 JSON 请求，每行一个 JSON 响应；空行跳过；协议与编码不在本层裁决（零业务）。

import { createInterface, type Interface } from 'node:readline'
import type { ControlRpc } from './control-rpc.ts'

export interface ControlLoopOptions {
  stdin: NodeJS.ReadableStream
  stdout: NodeJS.WritableStream
  onError?: (error: unknown) => void
}

export function runControlLoop(rpc: ControlRpc, opts: ControlLoopOptions): Interface {
  const rl = createInterface({ input: opts.stdin, crlfDelay: Infinity })
  rl.on('line', (line) => {
    if (!line.trim()) return
    void rpc.handleLine(line).then(
      (resp) => opts.stdout.write(`${JSON.stringify(resp)}\n`),
      (error) => opts.onError?.(error),
    )
  })
  return rl
}
