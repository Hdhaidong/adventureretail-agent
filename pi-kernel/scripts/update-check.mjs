// scripts/update-check.mjs — 启动器更新检查(对齐 OpenWorker latest.json 消费端)。
// 用法:node scripts/update-check.mjs [feedUrl]
//   feedUrl 支持 http(s):// 与 file://(本地测试);与标准仓根 VERSION 比较。
//   输出 JSON 决策 { updateAvailable, local, latest, url?, sha256? };退出码 1=有更新。
//   检查失败(离线/网络)不阻断启动:输出 updateAvailable:false 并退出 0。

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const localVersion = readFileSync(join(repoRoot, 'VERSION'), 'utf8').trim()
const feedUrl = process.argv[2] ?? 'latest.json'

function gt(a, b) {
  const pa = String(a).split('.').map(Number)
  const pb = String(b).split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return true
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return false
  }
  return false
}

async function fetchFeed(url) {
  if (url.startsWith('file://')) {
    return JSON.parse(readFileSync(new URL(url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), 'utf8'))
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

try {
  const feed = await fetchFeed(feedUrl)
  const latest = String(feed.version ?? '')
  const updateAvailable = gt(latest, localVersion)
  console.log(
    JSON.stringify({
      updateAvailable,
      local: localVersion,
      latest,
      ...(updateAvailable ? { url: feed.url, sha256: feed.sha256 } : {}),
    }),
  )
  process.exit(updateAvailable ? 1 : 0)
} catch (error) {
  console.log(
    JSON.stringify({
      updateAvailable: false,
      local: localVersion,
      error: `检查失败(离线/网络):${String((error && error.message) || error).slice(0, 120)}`,
    }),
  )
  process.exit(0)
}
