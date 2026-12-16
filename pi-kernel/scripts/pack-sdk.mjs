// scripts/pack-sdk.mjs — 打包 control SDK:npm pack 出 tgz 进 dist/ + SHA256(人工执行;本脚本不经沙箱环境也可运行)
// 用法:cd pi-kernel && node scripts/pack-sdk.mjs
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sdkDir = join(root, 'sdk')
const distDir = resolve(root, '..', 'dist')

for (const f of ['client.ts', 'spawn.ts', 'protocol.ts', 'README.md']) {
  if (!existsSync(join(sdkDir, f))) {
    console.error(`[fatal] SDK 缺文件:${f}`)
    process.exit(1)
  }
}

const pkg = JSON.parse(readFileSync(join(sdkDir, 'package.json'), 'utf8'))
const stage = mkdtempSync(join(tmpdir(), 'ar-sdk-pack-'))
try {
  // 去私有化 + 去打包脚本(发布件不带 pack 引导)
  const publishPkg = { ...pkg, private: undefined, scripts: undefined, files: pkg.files }
  writeFileSync(join(stage, 'package.json'), JSON.stringify(publishPkg, null, 2) + '\n', 'utf8')
  for (const f of pkg.files ?? []) {
    if (f === 'README.md' || f === 'package.json') continue
    cpSync(join(sdkDir, f), join(stage, f))
  }
  mkdirSync(distDir, { recursive: true })
  const name = String(pkg.name).replace(/^@/, '').replaceAll('/', '-')
  const tgz = `${name}-${pkg.version}.tgz`
  execFileSync('npm', ['pack', stage, '--pack-destination', distDir], { stdio: 'inherit' })
  const out = join(distDir, tgz)
  if (!existsSync(out)) {
    console.error('[fatal] npm pack 未产出预期 tarball')
    process.exit(1)
  }
  const buf = readFileSync(out)
  const sha = createHash('sha256').update(buf).digest('hex')
  writeFileSync(`${out}.sha256`, `${sha}  ${tgz}\n`, 'utf8')
  console.log(`[ok] ${out}`)
  console.log(`[ok] sha256 ${sha}`)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
