# Adventure Retail agent - release packager
# Builds a clean versioned zip from the git commit (git archive, honors .gitignore and tracked files only).
# Usage:
#   powershell -ExecutionPolicy Bypass -File package-ar-agent.ps1 [-Version 2.0.0]
# Output: dist\adventure-retail-agent-<version>.zip  (release asset for pi-kernel v2.0.0)

param([string]$Version = '2.0.0')

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $repo 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null

# version file (aligned with pi-kernel release)
Set-Content -Path (Join-Path $repo 'VERSION') -Value $Version -Encoding ASCII -NoNewline
git -C $repo add VERSION 2>$null
$staged = git -C $repo status --short 2>$null
if ($staged) { git -C $repo commit -m "VERSION $Version" | Out-Null }

$out = Join-Path $dist "adventure-retail-agent-$Version.zip"
if (Test-Path $out) { Remove-Item $out -Force }
git -C $repo archive --format=zip --output=$out HEAD

$size = (Get-Item $out).Length
$count = 0
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($out)
$count = $zip.Entries.Count
$zip.Dispose()
$sha = (Get-FileHash $out -Algorithm SHA256).Hash.ToLower()
Set-Content -Path ($out + '.sha256') -Value "$sha  $([IO.Path]::GetFileName($out))" -Encoding ASCII
if ($env:AR_SIGN_CERT) {
  $st = Get-Command signtool -ErrorAction SilentlyContinue
  if ($st) { & signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /n $env:AR_SIGN_CERT $out | Out-Null; Write-Output 'signed  : yes (Authenticode)' }
  else { Write-Output 'signed  : skipped (signtool not found - install Windows SDK)' }
} else { Write-Output 'signed  : skipped (set AR_SIGN_CERT to enable)' }

Write-Output ("packaged: " + $out)
Write-Output ("sha256  : " + $sha)
Write-Output ("entries : " + $count + " files")
Write-Output ("size    : " + [math]::Round($size/1KB, 1) + " KB")
Write-Output ''
Write-Output ('Upload as release asset: pi-kernel v{0} (owner action, agent holds no credentials).' -f $Version)
Write-Output 'Note: zip = business facts repo (kernel repo is pi-kernel). _research/ excluded by gitignore.'
