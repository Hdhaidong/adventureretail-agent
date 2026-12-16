// scripts/make-update-feed.mjs — 自动更新发布源生成器(对齐 OpenWorker latest.json 模式)。
// 用法:node scripts/make-update-feed.mjs [baseUrl]
//   读取 标准仓根 VERSION + dist/adventureretail-agent-<ver>.zip → 标准仓根 dist/latest.json
//   { name, version, url, sha256, size, publishedAt }
// baseUrl 为发布 zip 的可下载地址前缀(缺省本地相对路径;上线时指向 GitHub Releases/对象存储)。
// 配套:scripts/update-check.mjs(启动器更新检查)消费本文件。

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// scripts/ → pi-kernel/ → 标准仓根(VERSION 与 dist 都在标准仓根)
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const version = readFileSync(join(repoRoot, 'VERSION'), 'utf8').trim()
const base = process.argv[2] ?? ''
const zipName = `adventureretail-agent-${version}.zip`
const zipPath = join(repoRoot, 'dist', zipName)

if (!existsSync(zipPath)) {
  console.error(`[fatal] 未找到发布包:${zipPath}(先打包再生成 feed)`)
  process.exit(1)
}
const buf = readFileSync(zipPath)
const sha256 = createHash('sha256').update(buf).digest('hex')

const feed = {
  name: 'Adventure Retail Agent',
  version,
  url: base ? `${base.replace(/\/$/, '')}/${zipName}` : zipName,
  sha256,
  size: buf.byteLength,
  publishedAt: new Date().toISOString(),
}

const feedPath = join(repoRoot, 'dist', 'latest.json')
writeFileSync(feedPath, JSON.stringify(feed, null, 2) + '\n', 'utf8')
console.log(`[ok] ${feedPath}`)
console.log(JSON.stringify(feed))
