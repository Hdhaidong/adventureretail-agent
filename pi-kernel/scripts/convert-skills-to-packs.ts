// scripts/convert-skills-to-packs.ts — 把 DSH/muse 技能目录转成 pi-kernel 知识包(pack.json)。
// 用法:npx jiti scripts/convert-skills-to-packs.ts --source <skills根目录> [--source <另一个根>] --out <输出目录>
// 规则:
//   - 递归扫描每个 source 根下含 SKILL.md 的目录 → 一个知识包(pack id = 目录名;同名后者跳过并告警);
//   - 包内全部 *.md 收为条目(id=文件名去扩展;_shared 引用的共享件复制进包内,条目名 shared-<名>);
//   - pack.json: { id, name, version, updatedAt, description(来自 SKILL.md 首个 # 标题), entries }。
// 输出可直接作为 createCliApp/createNativeKernelApp 的 knowledge.dirs 使用(knowledge_list/search/read 全可用)。

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative } from 'node:path'

interface PackManifest {
  id: string
  name: string
  version: string
  updatedAt: string
  description?: string
  entries: Array<{ id: string; title: string; file: string; tags: string[] }>
}

function listMdFiles(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.md')).map((f) => join(dir, f))
  } catch {
    return []
  }
}

function firstHeading(md: string): string | undefined {
  const m = md.match(/^#\s+(.+)$/m)
  return m?.[1]?.trim()
}

/** 找一个根下所有含 SKILL.md 的目录(递归) */
function findSkillDirs(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    if (existsSync(join(dir, 'SKILL.md'))) {
      out.push(dir)
      return
    }
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(dir, e.name))
    }
  }
  walk(root)
  return out
}

function main(): number {
  const argv = process.argv.slice(2)
  const sources: string[] = []
  let out = ''
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--source') sources.push(argv[++i]!)
    else if (argv[i] === '--out') out = argv[++i]!
  }
  if (sources.length === 0 || !out) {
    console.error('用法:npx jiti scripts/convert-skills-to-packs.ts --source <skills根目录> [--source ...] --out <输出目录>')
    return 1
  }

  let packs = 0
  const seenIds = new Set<string>()
  for (const src of sources) {
    if (!existsSync(src)) {
      console.warn(`[warn] source 不存在,跳过:${src}`)
      continue
    }
    for (const skillDir of findSkillDirs(src)) {
      const packId = basename(skillDir)
      if (seenIds.has(packId)) {
        console.warn(`[warn] 包 id 重复,跳过:${packId}(先到先得)`)
        continue
      }
      seenIds.add(packId)
      const packDir = join(out, packId)
      mkdirSync(packDir, { recursive: true })

      // 收集包内 md:自身目录全部 + 同根 _shared 共享件
      const files = listMdFiles(skillDir)
      const sharedDir = join(skillDir, '..', '_shared')
      const sharedFiles = existsSync(sharedDir) ? listMdFiles(sharedDir) : []

      const entries: PackManifest['entries'] = []
      for (const file of files) {
        const name = basename(file)
        cpSync(file, join(packDir, name))
        const content = readFileSync(file, 'utf8')
        entries.push({
          id: name.replace(/\.md$/i, '').toLowerCase(),
          title: firstHeading(content) ?? name.replace(/\.md$/i, ''),
          file: name,
          tags: [packId],
        })
      }
      for (const file of sharedFiles) {
        const name = `shared-${basename(file)}`
        cpSync(file, join(packDir, name))
        const content = readFileSync(file, 'utf8')
        entries.push({
          id: name.replace(/\.md$/i, '').toLowerCase(),
          title: firstHeading(content) ?? name.replace(/\.md$/i, ''),
          file: name,
          tags: [packId, 'shared'],
        })
      }

      const skillMd = files.find((f) => basename(f).toLowerCase() === 'skill.md')
      const description = skillMd ? firstHeading(readFileSync(skillMd, 'utf8')) : undefined
      const manifest: PackManifest = {
        id: packId,
        name: description ?? packId,
        version: '1.0.0',
        updatedAt: new Date().toISOString(),
        ...(description ? { description } : {}),
        entries,
      }
      writeFileSync(join(packDir, 'pack.json'), JSON.stringify(manifest, null, 2), 'utf8')
      packs++
      console.log(`[pack] ${packId}: ${entries.length} 条目 → ${relative(process.cwd(), packDir) || packDir}`)
    }
  }
  console.log(`\n完成:${packs} 个知识包 → ${out}`)
  return packs > 0 ? 0 : 1
}

process.exit(main())
