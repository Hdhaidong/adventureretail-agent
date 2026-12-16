# scripts/absorb-openworker-core.ps1 — OpenWorker 核心引擎源码拉取(重试+延时版)
# 只拉 coworker/(Python 引擎)+ 根配置,跳过大宗(tests/surfaces/harness/deploy)

param(
    [string]$DestRoot = 'C:\Users\HD\adventure-retail\openworker',
    [int]$DelayMs = 200,
    [int]$MaxRetries = 3
)

$ErrorActionPreference = 'Stop'
$blobs = Get-Content "$env:TEMP\ow-blobs.txt" -Encoding UTF8 | Where-Object { $_.Trim() }

# 只拉: coworker/ + 根配置(无 / 的文件) + skills/
$targets = @()
foreach ($line in $blobs) {
    $parts = $line -split '\|', 3
    if ($parts.Count -lt 3) { continue }
    $path = $parts[0]; $sha = $parts[2]
    $inScope = ($path.StartsWith('coworker/') -or $path.StartsWith('skills/') -or -not $path.Contains('/'))
    if ($inScope) { $targets += @{ path = $path; sha = $sha } }
}
Write-Host "target files=$($targets.Count) (coworker + skills + root configs)"

$done = 0; $failed = 0
foreach ($t in $targets) {
    $path = $t.path; $sha = $t.sha
    $ok = $false
    for ($retry = 0; $retry -lt $MaxRetries; $retry++) {
        try {
            $r = gh api "repos/andrewyng/openworker/git/blobs/$sha" 2>$null | ConvertFrom-Json
            if (-not $r.content) { throw 'empty content' }
            $bytes = [Convert]::FromBase64String($r.content)
            $dest = Join-Path $DestRoot ($path -replace '/', '\')
            $dir = Split-Path -Parent $dest
            if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
            [System.IO.File]::WriteAllBytes($dest, $bytes)
            $ok = $true
            break
        } catch {
            if ($retry -lt $MaxRetries - 1) { Start-Sleep -Seconds (2 * ($retry + 1)) }
        }
    }
    if ($ok) { $done++ } else { $failed++; Write-Host "[FAIL] $path" }
    if ($done % 30 -eq 0 -and $done -gt 0) { Write-Host "  $done/$($targets.Count) (fail=$failed)" }
    Start-Sleep -Milliseconds $DelayMs
}
Write-Host "=== CORE SOURCE: done=$done failed=$failed total=$($targets.Count) ==="
Write-Host "dest=$DestRoot"
