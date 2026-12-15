// Adventure Retail 品牌客户端启动入口:npm run brand
// PLAN-v3 M1:切换 durable 底座装配;M3:控制台以投影形式接回(durable/projections.ts)。
import { createCliApp, loadBrandEnvFile } from '../cli/cli-app.ts'

loadBrandEnvFile()
const app = await createCliApp({}).catch((error: unknown): never => {
  console.error(`[adventure-retail] 启动失败:${String(error)}`)
  process.exit(1)
})
// 控制台 server.listen 后进程自持;keepalive 仅作保险(server 意外全部关闭时防退出)。
const keepalive = setInterval(() => {}, 60_000)
const shutdown = async (): Promise<void> => {
  clearInterval(keepalive)
  try {
    // cli-app 覆盖的 close:先关 console 再关 durable 底座
    await app.close()
  } finally {
    process.exit(0)
  }
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
console.log(
  `[adventure-retail] 内核已就绪(durable 底座):stateDir=${app.stateDir} model=${app.model.provider}/${app.model.modelId}`,
)
console.log(`[adventure-retail] 控制台:http://127.0.0.1:${app.console.port}`)
if (app.consoleToken) {
  console.log(`[adventure-retail] 鉴权:URL 加 ?access_token=<token> 或请求头 Authorization: Bearer <token>`)
}
