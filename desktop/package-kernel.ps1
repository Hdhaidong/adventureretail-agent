# Adventure Retail agent - KERNEL packager (v1.0, pure agent, NO business layer)
# Stages kernel-only files and zips them: dist\ar-kernel-<version>.zip
# Usage:
#   powershell -ExecutionPolicy Bypass -File package-kernel.ps1 [-Version 1.0]

param([string]$Version = '1.2')

$ErrorActionPreference = 'Stop'
$repo  = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $env:TEMP ("ar-kernel-" + [guid]::NewGuid().ToString('N').Substring(0,8))
$dist  = Join-Path $repo 'dist'
New-Item -ItemType Directory -Force -Path $dist, $stage | Out-Null

# --- kernel file manifest (NO business layer) ---
$manifest = @(
  @{ src = "$repo\routes\pi\kernel-AGENTS.md";  dst = 'AGENTS.md' },                # business-free persona
  @{ src = "$repo\routes\pi\kernel-README.md";  dst = 'README.md' },
  @{ src = "$repo\routes\pi\kernel-README.md";  dst = 'routes\pi\kernel-README.md' },
  @{ src = "$repo\routes\pi\dua-launchers.ps1"; dst = 'routes\pi\dua-launchers.ps1' },
  @{ src = "$repo\desktop\ar-agent.ps1";        dst = 'desktop\ar-agent.ps1' },
  @{ src = "$repo\desktop\ar-panel.ps1";        dst = 'desktop\ar-panel.ps1' },
  @{ src = "$repo\desktop\ar-chat.ps1";         dst = 'desktop\ar-chat.ps1' },
  @{ src = "$repo\desktop\install-ar-agent.ps1";dst = 'install-ar-agent.ps1' },
  @{ src = "$repo\desktop\swarm.ps1";           dst = 'desktop\swarm.ps1' },
  @{ src = "$repo\desktop\register-cron.ps1";   dst = 'desktop\register-cron.ps1' },
  @{ src = "$repo\desktop\swarm-tasks.sample.txt"; dst = 'desktop\swarm-tasks.sample.txt' },
  @{ src = "$repo\desktop\electron\package.json";  dst = 'electron\package.json' },
  @{ src = "$repo\desktop\electron\main.js";       dst = 'electron\main.js' },
  @{ src = "$repo\desktop\electron\preload.js";    dst = 'electron\preload.js' },
  @{ src = "$repo\desktop\electron\index.html";    dst = 'electron\index.html' },
  @{ src = "$repo\desktop\panel-server.mjs";        dst = 'desktop\panel-server.mjs' },
  @{ src = "$repo\desktop\multi-tab-server.js";     dst = 'desktop\multi-tab-server.js' },
  @{ src = "$repo\desktop\dashboard-server.js";     dst = 'desktop\dashboard-server.js' },
  @{ src = "$repo\desktop\chat-server.js";          dst = 'desktop\chat-server.js' },
  @{ src = "$repo\desktop\chat.html";               dst = 'desktop\chat.html' },
  @{ src = "$repo\desktop\panel-ui.html";           dst = 'desktop\panel-ui.html' },
  @{ src = "$repo\desktop\supplier-app.html";       dst = 'desktop\supplier-app.html' },
  @{ src = "$repo\desktop\launch-app.ps1";          dst = 'desktop\launch-app.ps1' },
  @{ src = "$repo\desktop\AdventureRetailAgent.cmd";dst = 'desktop\AdventureRetailAgent.cmd' },
  @{ src = "$repo\desktop\AR-Panel.cmd";            dst = 'desktop\AR-Panel.cmd' },
  @{ src = "$repo\VERSION";                          dst = 'VERSION' },
  @{ src = "$repo\routes\pi\durable-host\host.mjs";      dst = 'durable-host\host.mjs' },
  @{ src = "$repo\routes\pi\durable-host\scheduler.mjs"; dst = 'durable-host\scheduler.mjs' },
  @{ src = "$repo\routes\pi\durable-host\multi-agent.mjs"; dst = 'durable-host\multi-agent.mjs' },
  @{ src = "$repo\routes\pi\durable-host\package.json";  dst = 'durable-host\package.json' },
  @{ src = "$repo\routes\pi\durable-host\README.md";     dst = 'durable-host\README.md' }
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

# --- safety: assert NO business files staged ---
$business = Get-ChildItem $stage -Recurse -File | Where-Object { $_.FullName -match 'skills\\(target-ops|walmart-ops|homedepot-ops|marketplace-ops)|channels\\|_platform-agent-spec' }
if ($business) { Write-Output '[FAIL] business files detected in kernel package!'; $business | Select-Object -ExpandProperty FullName; exit 1 }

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
Write-Output 'Pure kernel package - no business layer (UI channel cards are demo facts, engine boundary unaffected). Release as pi-kernel asset (owner action).'
