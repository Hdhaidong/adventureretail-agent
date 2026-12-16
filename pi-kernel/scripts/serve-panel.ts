// scripts/serve-panel.ts — 本地起一个非业务化底座的 console(用于看面板/截图,非生产入口)
// 用法:npx jiti scripts/serve-panel.ts   (PANEL_PORT 覆写端口,默认 8901;PANEL_STATE_DIR 覆写状态目录)
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCliApp } from '../cli/cli-app.ts'

const port = Number(process.env.PANEL_PORT ?? 8901)
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
// 状态目录:env 覆写 > 缺省系统临时目录(沙箱/只读仓安全)
const stateDir = process.env.PANEL_STATE_DIR ?? join(tmpdir(), 'panel-demo')
// 知识包:仓库内置 knowledge + 已转换技能包(转换器缺省输出在 C:\Users\HD\skills-converted,存在即挂)
const knowledgeDirs = [join(repoRoot, 'knowledge')]
const skillsConverted = process.env.SKILLS_DIR ?? 'C:/Users/HD/skills-converted'
if (existsSync(skillsConverted)) knowledgeDirs.push(skillsConverted)
const app = await createCliApp({
  stateDir,
  consolePort: port,
  knowledge: { dirs: knowledgeDirs },
})
console.log(`panel: http://127.0.0.1:${app.consolePort}`)
console.log(`state: ${app.stateDir}`)

process.on('SIGINT', async () => {
  await app.close()
  process.exit(0)
})

// 常驻(REPL 由 cli-main 提供;这里只服务面板)
setInterval(() => {}, 1 << 30)
