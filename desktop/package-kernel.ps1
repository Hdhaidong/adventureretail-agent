# Adventure Retail agent - KERNEL packager (pure agent kernel, NO business layer)
# Stages kernel-only files and zips them: dist\ar-kernel-<version>.zip
# Usage:
#   powershell -ExecutionPolicy Bypass -File package-kernel.ps1 [-Version 1.3]

param([string]$Version = '1.3')

$ErrorActionPreference = 'Stop'
$repo  = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $env:TEMP ("ar-kernel-" + [guid]::NewGuid().ToString('N').Substring(0,8))
$dist  = Join-Path $repo 'dist'
New-Item -ItemType Directory -Force -Path $dist, $stage | Out-Null

# --- kernel file manifest (NO business layer / NO business UI) ---
$manifest = @(
  @{ src = "$repo\routes\pi\kernel-AGENTS.md";     dst = 'AGENTS.md' },
  @{ src = "$repo\routes\pi\kernel-README.md";     dst = 'README.md' },
  @{ src = "$repo\routes\pi\kernel-README.md";     dst = 'routes\pi\kernel-README.md' },
  @{ src = "$repo\routes\pi\dua-launchers.ps1";    dst = 'routes\pi\dua-launchers.ps1' },
  @{ src = "$repo\desktop\ar-agent.ps1";           dst = 'desktop\ar-agent.ps1' },
  @{ src = "$repo\desktop\ar-panel.ps1";           dst = 'desktop\ar-panel.ps1' },
  @{ src = "$repo\desktop\ar-chat.ps1";            dst = 'desktop\ar-chat.ps1' },
  @{ src = "$repo\desktop\install-ar-agent.ps1";   dst = 'install-ar-agent.ps1' },
  @{ src = "$repo\desktop\swarm.ps1";              dst = 'desktop\swarm.ps1' },
  @{ src = "$repo\desktop\register-cron.ps1";      dst = 'desktop\register-cron.ps1' },
  @{ src = "$repo\desktop\swarm-tasks.sample.txt"; dst = 'desktop\swarm-tasks.sample.txt' },
  @{ src = "$repo\desktop\kernel-panel.html";      dst = 'desktop\kernel-panel.html' },
  @{ src = "$repo\desktop\kernel-server.mjs";      dst = 'desktop\kernel-server.mjs' },
  @{ src = "$repo\desktop\AdventureRetailAgent.cmd"; dst = 'desktop\AdventureRetailAgent.cmd' },
  @{ src = "$repo\desktop\AR-Panel.cmd";           dst = 'desktop\AR-Panel.cmd' },
  @{ src = "$repo\desktop\electron\package.json";  dst = 'electron\package.json' },
  @{ src = "$repo\desktop\electron\main.js";       dst = 'electron\main.js' },
  @{ src = "$repo\desktop\electron\preload.js";    dst = 'electron\preload.js' },
  @{ src = "$repo\desktop\kernel-panel.html";      dst = 'electron\index.html' },
  @{ src = "$repo\VERSION";                        dst = 'VERSION' },
  @{ src = "$repo\routes\pi\durable-host\host.mjs";         dst = 'durable-host\host.mjs' },
  @{ src = "$repo\routes\pi\durable-host\scheduler.mjs";    dst = 'durable-host\scheduler.mjs' },
  @{ src = "$repo\routes\pi\durable-host\multi-agent.mjs";  dst = 'durable-host\multi-agent.mjs' },
  @{ src = "$repo\routes\pi\durable-host\package.json";     dst = 'durable-host\package.json' },
  @{ src = "$repo\routes\pi\durable-host\README.md";        dst = 'durable-host\README.md' }
)
foreach ($m in $manifest) {
  if (-not (Test-Path $m.src)) { Write-Output "[FAIL] missing: $($m.src)"; exit 1 }
  $dstPath = Join-Path $stage $m.dst
  New-Item -ItemType Directory -Force -Path (Split-Path $dstPath) | Out-Null
  Copy-Item $m.src $dstPath -Force
}
Set-Content -Path (Join-Path $stage 'VERSION') -Value $Version -Encoding ASCII -NoNewline

# --- empty skills mount point (business packs go here later) ---
New-Item -ItemType Directory -Force -Path (Join-Path $stage '.pi\skills') | Out-Null
Set-Content -Path (Join-Path $stage '.pi\skills\README.txt') -Value 'Drop skill packs here (directories containing SKILL.md), then /reload in pi.' -Encoding ASCII

# --- safety: assert NO business files / business words staged ---
$business = Get-ChildItem $stage -Recurse -File | Where-Object { $_.FullName -match 'skills\\(target-ops|walmart-ops|homedepot-ops|wayfair-ops|marketplace-ops|ecom-ops)|channels\\|_platform-agent-spec' }
if ($business) { Write-Output '[FAIL] business files detected in kernel package!'; $business | Select-Object -ExpandProperty FullName; exit 1 }
$bizWords = 'target-ops|walmart-ops|homedepot-ops|wayfair-ops|marketplace-ops|ecom-ops|supplier-fastener|buyer-pool-mining|xiaohongshu|capability-ledger|supplier-app|panel-server|chat\.html|panel-ui\.html|marketplace-ops/channels'
$textHits = Get-ChildItem $stage -Recurse -File -Include '*.md','*.ps1','*.js','*.mjs','*.html','*.txt','*.json' |
  Select-String -Pattern $bizWords -Encoding UTF8 -List
if ($textHits) {
  Write-Output '[FAIL] business words detected in kernel package content:'
  $textHits | ForEach-Object { Write-Output ("  " + $_.Path.Substring($stage.Length + 1) + ": " + $_.Line.Trim().Substring(0, [Math]::Min(90, $_.Line.Trim().Length))) }
  exit 1
}

# --- zip ---
$out = Join-Path $dist "ar-kernel-$Version.zip"
if (Test-Path $out) { Remove-Item $out -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($stage, $out)
Remove-Item $stage -Recurse -Force

$size = (Get-Item $out).Length
$zip = [IO.Compression.ZipFile]::OpenRead($out); $count = $zip.Entries.Count; $zip.Dispose()
$sha = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
Set-Content -Path ($out + '.sha256') -Value "$sha  $([IO.Path]::GetFileName($out))" -Encoding ASCII
if ($env:AR_SIGN_CERT) {
  $st = Get-Command signtool -ErrorAction SilentlyContinue
  if ($st) { & signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /n $env:AR_SIGN_CERT $out | Out-Null; Write-Output 'signed  : yes (Authenticode)' }
  else { Write-Output 'signed  : skipped (signtool not found - install Windows SDK)' }
} else { Write-Output 'signed  : skipped (set AR_SIGN_CERT to enable)' }
Write-Output ("packaged: " + $out)
Write-Output ("entries : " + $count)
Write-Output ("size    : " + [math]::Round($size/1KB, 1) + " KB")
Write-Output ("sha256  : " + $sha)
Write-Output 'Pure kernel package - no business layer / no business UI.'
