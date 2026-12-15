// durable/own-data-native.ts — 自研数据端点(官方 pi-durable 原语版,SAW v2 迁移)。
// 纯内存模块(端点调用),无 defineDoc;只把 data_* 工具包成 defineExtension。
// DataEndpoint 复用旧 plugins/own-data.ts(端点契约无需迁移),本模块即 durable 装配面。

import { Type } from '@earendil-works/pi-ai'
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable'
import type { DataEndpoint } from './own-data.ts'

export function createNativeOwnData(endpoints: DataEndpoint[], opts?: { prefix?: string }): { extension: Extension } {
  const prefix = opts?.prefix ?? 'data_'
  const tools = endpoints.map((ep) =>
    defineTool({
      name: `${prefix}${ep.name}`,
      description: ep.description,
      parameters: Type.Record(Type.String(), Type.Any()),
      async execute(params) {
        const apiKey = ep.envKey ? process.env[ep.envKey] : undefined
        if (ep.envKey && !apiKey) return { output: [{ type: 'text', text: `[未配置] ${ep.name} 需要环境变量 ${ep.envKey}` }] }
        const value = await ep.call(params as Record<string, unknown>, { apiKey })
        return { output: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] }
      },
    }),
  )
  const extension = defineExtension({ name: 'own-data', tools })
  return { extension }
}

export type { DataEndpoint }
