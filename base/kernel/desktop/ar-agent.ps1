# Adventure Retail Agent - Desktop launcher menu (PI DUA kernel, business-free)
# Called by the desktop .cmd. ASCII-safe console output.
# Paths derive from this script's location: works in the dev repo and in an
# extracted kernel package (desktop/ -> package root with .pi/skills + VERSION).

$ErrorActionPreference = 'Continue'
$repo  = Split-Path -Parent $PSScriptRoot
if ($env:AR_REPO) { $repo = $env:AR_REPO }

$piCli = @((Join-Path $repo '.pi\agent\bin\pi.ps1'), (Join-Path $env:USERPROFILE '.pi\agent\bin\pi.ps1')) |
  Where-Object { Test-Path $_ } | Select-Object -First 1
$kernel = if (Test-Path (Join-Path $repo 'VERSION')) { (Get-Content (Join-Path $repo 'VERSION') -TotalCount 1).Trim() } else { '?' }
$piVer  = if (Test-Path 'D:\AppMigrated\pi\agent\install\current-version') { (Get-Content 'D:\AppMigrated\pi\agent\install\current-version' -TotalCount 1).Trim() } else { '?' }

if (-not $piCli) {
  Write-Host '[X] PI CLI not found (searched repo .pi and ~\.pi). Run install-ar-agent.ps1 first.' -ForegroundColor Red
  Read-Host 'Enter to exit'; exit 1
}

function Show-Header {
  Clear-Host
  Write-Host '=============================================' -ForegroundColor DarkCyan
  Write-Host '  Adventure Retail Agent  (PI DUA kernel)'    -ForegroundColor Cyan
  Write-Host "  kernel: v$kernel | runtime: pi $piVer | no business layer" -ForegroundColor Gray
  Write-Host '=============================================' -ForegroundColor DarkCyan
  Write-Host ''
  $listen = Get-NetTCPConnection -LocalPort 3425 -State Listen -ErrorAction SilentlyContinue
  if (-not $listen) {
    Write-Host '  [!] Model channel check: local proxy :3425 not running.' -ForegroundColor Yellow
    Write-Host '      If sessions fail with "No API key": open pi and run /login,' -ForegroundColor Yellow
    Write-Host '      OR start your local model proxy. (Ignore if you already' -ForegroundColor Yellow
    Write-Host '      configured another provider via /login.)' -ForegroundColor Yellow
    Write-Host ''
  } else {
    Write-Host '  [ok] Model channel: local proxy :3425 LISTENING' -ForegroundColor Green
    Write-Host ''
  }
  Write-Host '  [1] L1  Standard engine (READ-ONLY)  - intel / Q&A / self-check'
  Write-Host '  [2] L2  High engine (MATERIAL WRITE) - packs / SOP / reports'
  Write-Host '  [3] Smoke test (load first mounted pack)'
  Write-Host '  [4] Web panel (kernel panel :8901)'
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

function Start-WebPanel {
  $listen = Get-NetTCPConnection -LocalPort 8901 -State Listen -ErrorAction SilentlyContinue
  if (-not $listen) {
    $ks = Join-Path $PSScriptRoot 'kernel-server.mjs'
    if (Test-Path $ks) {
      Start-Process 'node' -ArgumentList ('"{0}"' -f $ks) -WorkingDirectory $repo -WindowStyle Hidden
      Start-Sleep -Seconds 1
    } else {
      Write-Host '  (kernel-server.mjs not found)' -ForegroundColor DarkGray; return
    }
  }
  Start-Process 'http://localhost:8901'
}

while ($true) {
  Show-Header
  switch (Read-Host 'Select') {
    '1' { Invoke-Engine 'L1' '' }
    '2' { Invoke-Engine 'L2' '' }
    '3' {
      $pack = Get-ChildItem (Join-Path $repo '.pi\skills') -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($pack) { Invoke-Engine 'L1' ("Load skill pack '{0}' via /skill:{0}. Reply with its SKILL.md title and version only." -f $pack.Name) }
      else { Write-Host '  (no packs mounted - drop skill packs into .pi\skills\)' -ForegroundColor DarkGray }
    }
    '4' { Start-WebPanel }
    '5' { & (Join-Path $PSScriptRoot 'ar-panel.ps1') }
    '0' { exit 0 }
    default { }
  }
  Write-Host ''
  Read-Host 'Session ended. Enter to return to menu'
}
