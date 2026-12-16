# Adventureretail agent - PI DUA launcher
# L1 = standard engine (read-only: no write, no bash)  |  L2 = high-performance engine (read/edit/write, no bash)
# Usage:
#   pwsh -File routes\pi\dua-launchers.ps1 -Engine L1 -Task "your task"
#   pwsh -File routes\pi\dua-launchers.ps1 -Engine L2 -Task "your task" [-Tenant <name>]
# Model override per engine via env vars AR_L1_MODEL / AR_L2_MODEL (e.g. "magpie/codex-gpt-6-luna").
# Without override, pi uses settings.json default model for both engines.
# Multi-tenant v1: -Tenant <name> isolates L2 session/data into .tenants\<name>\sessions (accounts P2 groundwork).
# Prereq: model channel configured (magpie :3425 running, or /login with any provider).
# NOTE: run from anywhere; the script cd's the agent into the repo root so AGENTS.md and
# .pi\skills\* are discovered as project-local files (trusted via -a).

param(
  [ValidateSet('L1','L2')][string]$Engine = 'L2',
  [string]$Task = '',
  [string]$Tenant = ''
)

$ErrorActionPreference = 'Stop'
$repo  = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)   # routes\pi -> repo root
$piCli = @((Join-Path $PSScriptRoot '.pi\agent\bin\pi.ps1'), (Join-Path $env:USERPROFILE '.pi\agent\bin\pi.ps1')) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not (Test-Path $piCli)) { Write-Output "FAIL: pi CLI not found at $piCli"; exit 1 }

$tenantDir = $null
if ($Tenant) {
  $tenantDir = Join-Path $repo (Join-Path '.tenants' $Tenant)
  New-Item -ItemType Directory -Force -Path $tenantDir | Out-Null
}

if ($Engine -eq 'L1') {
  $tools = 'read'
  $model = $env:AR_L1_MODEL
  $extra = @('--no-session', '--thinking', 'low')
} else {
  $tools = 'read,edit,write'
  $model = $env:AR_L2_MODEL
  $sessionDir = if ($tenantDir) { Join-Path $tenantDir 'sessions' } else { Join-Path $repo '.pi\sessions' }
  $extra = @('--session-dir', $sessionDir, '--thinking', 'high')
}

Set-Location $repo
$piArgs = @('-a', '-t', $tools)          # -a: trust project-local files (AGENTS.md, .pi\skills) for this run
if ($model) { $piArgs += @('--model', $model) }
$piArgs += $extra
if ($Task) { $piArgs += $Task }

& $piCli @piArgs
exit $LASTEXITCODE
