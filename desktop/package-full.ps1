Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression

$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\HD\adventure-retail'
$electronDist = Join-Path $repo 'desktop\electron\node_modules\electron\dist'
$stage = Join-Path $env:TEMP ('ar-desktop-' + [guid]::NewGuid().ToString('N').Substring(0,8))
$version = '1.0.0'
$dist = Join-Path $repo 'dist'
$out = Join-Path $dist "AdventureRetailAgent-$version-full.zip"

# 1. verify electron binary exists
if (-not (Test-Path (Join-Path $electronDist 'electron.exe'))) {
  Write-Output 'FAIL: electron.exe not found. Run npm install in desktop\electron\ first.'; exit 1
}

# 2. stage: copy Electron runtime (binary + DLLs + resources)
New-Item -ItemType Directory -Force -Path $stage | Out-Null
Copy-Item "$electronDist\*" $stage -Recurse -Force

# 3. copy app files (overwrite Electron's default package.json etc.)
$appFiles = @(
  @{src="$repo\desktop\electron\main.js"; dst='resources\app\main.js'},
  @{src="$repo\desktop\electron\preload.js"; dst='resources\app\preload.js'},
  @{src="$repo\desktop\electron\index.html"; dst='resources\app\index.html'},
  @{src="$repo\desktop\electron\package.json"; dst='resources\app\package.json'}
)
foreach ($f in $appFiles) {
  $dstPath = Join-Path $stage $f.dst
  New-Item -ItemType Directory -Force -Path (Split-Path $dstPath) | Out-Null
  Copy-Item $f.src $dstPath -Force
}

# 4. copy kernel files
$kernelFiles = @(
  @{src="$repo\routes\pi\kernel-AGENTS.md"; dst='AGENTS.md'},
  @{src="$repo\routes\pi\kernel-README.md"; dst='README.md'},
  @{src="$repo\routes\pi\dua-launchers.ps1"; dst='scripts\dua-launchers.ps1'},
  @{src="$repo\desktop\swarm.ps1"; dst='scripts\swarm.ps1'},
  @{src="$repo\desktop\register-cron.ps1"; dst='scripts\register-cron.ps1'},
  @{src="$repo\desktop\swarm-tasks.sample.txt"; dst='scripts\swarm-tasks.sample.txt'}
)
foreach ($f in $kernelFiles) {
  $dstPath = Join-Path $stage $f.dst
  New-Item -ItemType Directory -Force -Path (Split-Path $dstPath) | Out-Null
  Copy-Item $f.src $dstPath -Force
}

# 5. create launcher .cmd files
$launchMain = @"
@echo off
title Adventure Retail Agent (PI DUA)
chcp 65001 >nul
cd /d "%~dp0"
start "" "%~dp0electron.exe" .
"@; [IO.File]::WriteAllText((Join-Path $stage 'AdventureRetailAgent.cmd'), $launchMain) | Out-Null

$launchPanel = @"
@echo off
title AR Agent - Native Panel
chcp 65001 >nul
cd /d "%~dp0"
start "" "%~dp0electron.exe" . --panel
"@; [IO.File]::WriteAllText((Join-Path $stage 'AR-Panel.cmd'), $launchPanel) | Out-Null

# 6. VERSION
Set-Content (Join-Path $stage 'VERSION') $version -Encoding ASCII -NoNewline

# 7. safety: no business files
$business = Get-ChildItem $stage -Recurse -File | Where-Object { $_.FullName -match 'target-ops|walmart-ops|homedepot-ops|wayfair-ops|marketplace-ops|capability-ledger|channels' }
if ($business) { Write-Output '[FAIL] business files detected!'; $business | Select-Object -ExpandProperty FullName; exit 1 }

# 8. zip (compression level: optimal)
if (Test-Path $out) { Remove-Item $out -Force }
$zip = [System.IO.Compression.ZipFile]::Open($out, [System.IO.Compression.ZipArchiveMode]::Create)
$stageDir = Get-ChildItem $stage -Recurse -File
foreach ($f in $stageDir) {
  $rel = $f.FullName.Substring($stage.Length + 1).Replace('\','/')
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
}
$zip.Dispose()

# 9. SHA256
$sha = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
Set-Content ($out + '.sha256') "$sha  $(Split-Path $out -Leaf)" -Encoding ASCII

# 10. report
$size = [math]::Round((Get-Item $out).Length/1MB, 1)
$count = $stageDir.Count
Write-Output "packaged: $out"
Write-Output "files: $count  size: $size MB  sha256: $($sha.Substring(0,16))..."
Write-Output ''
Write-Output 'User experience:'
Write-Output '  1. Download zip'
Write-Output '  2. Extract'
Write-Output '  3. Double-click AdventureRetailAgent.cmd'
Write-Output '  4. Panel window opens (no npm, no terminal, no config needed)'
Write-Output ''
Write-Output 'Upload as pi-kernel release asset (owner action).'

# cleanup stage
Remove-Item $stage -Recurse -Force
