# Adventureretail agent - Swarm orchestrator (pattern-4 multi-agent, process level)
# Spawns N parallel L1 read-only sessions, one per task line, collects outputs.
# This is the Windows落地 of the manual's "Swarm 3-64" promise (durable task graph is the v2 path).
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File swarm.ps1 -TasksFile .\tasks.txt [-MaxParallel 4] [-DryRun]
# tasks.txt: one task per line. Lines starting with # are skipped.
# NOTE: each session needs the model channel (key via /login or magpie). DryRun works without.

param(
  [string]$TasksFile = (Join-Path $PSScriptRoot 'swarm-tasks.sample.txt'),
  [int]$MaxParallel = 4,
  [switch]$DryRun
)

$ErrorActionPreference = 'Continue'
$repo  = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent $PSScriptRoot
if ($env:AR_REPO) { $repo = $env:AR_REPO }
$piCli = @((Join-Path $repo '.pi\agent\bin\pi.ps1'), (Join-Path $env:USERPROFILE '.pi\agent\bin\pi.ps1')) | Where-Object { Test-Path $_ } | Select-Object -First 1
$outDir = Join-Path $repo (Join-Path '.pi' ('swarm-' + (Get-Date -Format 'yyyyMMdd-HHmmss')))

if (-not (Test-Path $TasksFile)) { Write-Output "FAIL: tasks file not found: $TasksFile"; exit 1 }
$tasks = Get-Content $TasksFile -Encoding UTF8 | Where-Object { $_.Trim() -and -not $_.Trim().StartsWith('#') }
if (-not $tasks -or $tasks.Count -eq 0) { Write-Output 'FAIL: no tasks in file'; exit 1 }

$mode = ''
if ($DryRun) { $mode = '  [DRY RUN]' }
Write-Output ("Swarm: " + $tasks.Count + " tasks, max parallel " + $MaxParallel + $mode)

if ($DryRun) {
  $i = 0
  foreach ($t in $tasks) { $i++; Write-Output ("  worker {0:D2}: {1}" -f $i, $t.Substring(0, [Math]::Min(90, $t.Length))) }
  Write-Output 'DryRun ends (no model calls). Remove -DryRun to execute (needs model channel).'
  exit 0
}

New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$jobs = @()
$i = 0
foreach ($t in $tasks) {
  $i++
  while (@($jobs | Where-Object { $_.State -eq 'Running' }).Count -ge $MaxParallel) {
    Start-Sleep -Milliseconds 500
    foreach ($done in @($jobs | Where-Object { $_.State -ne 'Running' })) {
      Receive-Job $done -Keep | Out-File (Join-Path $outDir ("w{0:D2}.txt" -f $done.Id)) -Encoding UTF8
      $jobs = $jobs | Where-Object { $_.Id -ne $done.Id }
    }
  }
  $sb = {
    param($piCli, $repo, $t)
    Set-Location $repo
    & $piCli -a -t read --no-session --thinking low -p $t 2>&1
  }
  $jobs += Start-Job -ScriptBlock $sb -ArgumentList $piCli, $repo, $t -Name ("w{0:D2}" -f $i)
  Write-Output ("  spawned worker {0:D2}" -f $i)
}

Wait-Job -Job $jobs | Out-Null
foreach ($j in $jobs) {
  Receive-Job $j -Keep | Out-File (Join-Path $outDir ("{0}.txt" -f $j.Name)) -Encoding UTF8
  Remove-Job $j -Force
}
Write-Output ("Swarm done. Outputs: " + $outDir)
