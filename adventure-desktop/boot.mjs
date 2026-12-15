// boot.mjs — Electron 入口引导:jiti 加载 TS 主进程(与 pi-kernel 运行方式一致)。
// M4 打包时由 electron-builder 指向构建产物,本文件保持 dev 入口不变。
import { createJiti } from 'jiti'

const jiti = createJiti(import.meta.url, { interopDefault: true })
await jiti.import('./electron/main.ts')
