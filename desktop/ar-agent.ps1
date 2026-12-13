# Adventure Retail Agent - Desktop launcher menu (PI DUA)
# Called by the Desktop .cmd. ASCII-only output for console safety.
# Prereqs: PI 1.3.0 at C:\Users\HD\.pi\agent\bin\pi.ps1 ; model channel configured (/login or magpie running).

$ErrorActionPreference = 'Continue'
$repo  = 'C:\Users\HD\adventure-retail'
$piCli = 'C:\Users\HD\.pi\agent\bin\pi.ps1'

if (-not (Test-Path $piCli)) {
  Write-Host '[X] PI CLI not found at:' $piCli -ForegroundColor Red
  Read-Host 'Enter to exit'; exit 1
}

function Show-Header {
  Clear-Host
  Write-Host '=============================================' -ForegroundColor DarkCyan
  Write-Host '  Adventure Retail Agent  (PI DUA desktop)'   -ForegroundColor Cyan
  Write-Host '  kernel: pi-kernel v2.0.0 | runtime: pi 1.3.0' -ForegroundColor Gray
  Write-Host '=============================================' -ForegroundColor DarkCyan
  Write-Host ''
  # First-run wizard hint: model channel check (magpie 3425)
  $listen = Get-NetTCPConnection -LocalPort 3425 -State Listen -ErrorAction SilentlyContinue
  if (-not $listen) {
    Write-Host '  [!] Model channel check: magpie :3425 not running.' -ForegroundColor Yellow
    Write-Host '      If sessions fail with "No API key": open pi and run /login,' -ForegroundColor Yellow
    Write-Host '      OR start your magpie proxy. (You can also ignore this if' -ForegroundColor Yellow
    Write-Host '      you already configured another provider via /login.)' -ForegroundColor Yellow
    Write-Host ''
  } else {
    Write-Host '  [ok] Model channel: magpie :3425 LISTENING' -ForegroundColor Green
    Write-Host ''
  }
  Write-Host '  [1] L1  Standard engine (READ-ONLY)  - intel / Q&A / self-check'
  Write-Host '  [2] L2  High engine (MATERIAL WRITE) - pre-research / launch packs'
  Write-Host '  [3] Smoke test (target-ops skill load)'
  Write-Host '  [4] Open panel (dashboard v0.2 in browser)'
  Write-Host '  [5] Native panel (live status window)'
  Write-Host '  [0] Exit'
  Write-Host ''
}

function Invoke-Engine([string]$Engine, [string]$Task) {
  Set-Location $repo
  $tools = if ($Engine -eq 'L1') { 'read' } else { 'read,edit,write' }
  $extra = if ($Engine -eq 'L1') { @('--no-session','--thinking','low') } else { @('--session-dir',(Join-Path $repo '.pi\sessions'),'--thinking','high') }
  $piArgs = @('-a','-t',$tools) + $extra
  if ($Task) { $piArgs += $Task }
  & $piCli @piArgs
}

while ($true) {
  Show-Header
  switch (Read-Host 'Select') {
    '1' { Invoke-Engine 'L1' '' }
    '2' { Invoke-Engine 'L2' '' }
    '3' { Invoke-Engine 'L1' 'Load target-ops skill. Reply with its role definition table only.' }
    '4' {
      $panelHtml = Join-Path $repo 'prototype\index.html'
      if (Test-Path $panelHtml) { Start-Process $panelHtml }
      else { Write-Host '  (panel not included in kernel edition)' -ForegroundColor DarkGray }
    }
    '5' { & (Join-Path $PSScriptRoot 'ar-panel.ps1') }
    '0' { exit 0 }
    default { }
  }
  Write-Host ''
  Read-Host 'Session ended. Enter to return to menu'
}
