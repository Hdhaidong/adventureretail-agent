# build-skills.ps1 — 生成技能知识包到 resources/skills(打包前置步骤;源 = muse 完整包 + DSH 技能)
# 用法:powershell -ExecutionPolicy Bypass -File build-skills.ps1
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot

$out = Join-Path $PSScriptRoot 'resources\skills'
New-Item -ItemType Directory -Path $out -Force | Out-Host

npx jiti ..\pi-kernel\scripts\convert-skills-to-packs.ts `
  --source 'C:\Users\HD\muse-product-factory\skills' `
  --source 'C:\Users\HD\.dsh\skills' `
  --out $out

Write-Host '=== 打包内容 ===' -ForegroundColor Cyan
Get-ChildItem $out -Directory | ForEach-Object {
  $n = (Get-ChildItem $_.FullName -File -Filter '*.md' | Measure-Object).Count
  "$($_.Name): $n 条目"
} | Out-Host
Write-Host '✅ 技能包就绪(electron-builder extraResources 会打进安装器;运行时经 knowledge_list/search/read 可用)' -ForegroundColor Green
