# Adventure Retail agent - kernel self-update via GitHub releases
# Downloads the newest ar-kernel-*.zip (+sha256) from the kernel repo, verifies, extracts, merges.
# Uses the USER's own gh credentials (gh release download) - the agent holds no tokens.
# Usage: powershell -ExecutionPolicy Bypass -File update-kernel.ps1 [-Repo Hdhaidong/pi-kernel] [-Tag v2.1.0] [-Dest <dir>]

param(
  [string]$Repo = 'Hdhaidong/pi-kernel',
  [string]$Tag = 'v2.1.0',
  [string]$Dest = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
)

$ErrorActionPreference = 'Stop'
$tmp = Join-Path $env:TEMP ("ar-kernel-update-" + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

Write-Output "[1/4] downloading assets from $Repo@$Tag ..."
gh release download $Tag -R $Repo -p 'ar-kernel-*.zip' -p 'ar-kernel-*.zip.sha256' -D $tmp --clobber
$zip = Get-ChildItem $tmp -Filter 'ar-kernel-*.zip' | Where-Object { $_.Name -notmatch '\.sha256' } | Sort-Object Name -Descending | Select-Object -First 1
if (-not $zip) { Write-Output '[FAIL] no ar-kernel zip asset found'; exit 1 }

Write-Output "[2/4] verifying sha256 ..."
$shaFile = Join-Path $tmp ($zip.Name + '.sha256')
if (Test-Path $shaFile) {
  $expected = (Get-Content $shaFile -TotalCount 1).Split(' ')[0].Trim().ToLower()
  $actual = (Get-FileHash $zip.FullName -Algorithm SHA256).Hash.ToLower()
  if ($expected -ne $actual) { Write-Output "[FAIL] sha256 mismatch: $expected != $actual"; exit 1 }
  Write-Output "  sha256 OK ($actual)"
} else { Write-Output '  (no sha256 asset published - skipping verification)' }

Write-Output "[3/4] extracting -> $Dest ..."
Expand-Archive -Path $zip.FullName -DestinationPath $tmp\unpacked -Force
Copy-Item "$tmp\unpacked\*" $Dest -Recurse -Force

Write-Output "[4/4] done. Version file now:"
Get-Content (Join-Path $Dest 'VERSION') -ErrorAction SilentlyContinue
Remove-Item $tmp -Recurse -Force
Write-Output 'Hint: re-run install-ar-agent.ps1 -Repair to remount skill packs if needed.'
