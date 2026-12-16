# Adventureretail Agent - one-click installer / repairer (pure agent kernel, no business layer)
# Aligns with ChatGPT-desktop "works out of the box" expectation.
# Usage:
#   powershell -ExecutionPolicy Bypass -File install-ar-agent.ps1            (install/verify)
#   powershell -ExecutionPolicy Bypass -File install-ar-agent.ps1 -Repair    (re-mount skills + shortcuts)
# Checks: Node >= 22.19, PI CLI, kernel files, skill mounts, desktop shortcuts, model channel.
# It NEVER touches credentials.

param([switch]$Repair)

$ErrorActionPreference = 'Continue'
$repo  = $PSScriptRoot
if (-not (Test-Path (Join-Path $repo 'AGENTS.md'))) { $repo = Split-Path -Parent $PSScriptRoot }
$piCli = @((Join-Path $repo '.pi\agent\bin\pi.ps1'), (Join-Path $env:USERPROFILE '.pi\agent\bin\pi.ps1')) | Where-Object { Test-Path $_ } | Select-Object -First 1
$desk  = [Environment]::GetFolderPath('Desktop')
$ok = 0; $bad = 0
function Check([string]$name, [bool]$cond, [string]$hint) {
  if ($cond) { Write-Output ("[OK]   " + $name); $script:ok++ }
  else { Write-Output ("[FAIL] " + $name + "  -> " + $hint); $script:bad++ }
}

Write-Output '=== Adventureretail Agent installer (kernel) ==='

# 1. Node >= 22.19
$nodeOk = $false
try {
  $v = (& node --version 2>$null) -replace '^v',''
  $parts = $v.Split('.'); $nodeOk = ([int]$parts[0] -gt 22) -or ([int]$parts[0] -eq 22 -and ([int]$parts[1] -gt 19 -or ([int]$parts[1] -eq 19)))
  Check ("Node >= 22.19 (found $v)") $nodeOk 'install Node.js 22.19+ from nodejs.org'
} catch { Check 'Node.js' $false 'install Node.js 22.19+ from nodejs.org' }

# 2. PI CLI
Check 'PI CLI (managed install)' (Test-Path $piCli) 'install PI: powershell -c "irm https://pi.dev/install.ps1 | iex"'

# 3. Kernel package integrity (pure kernel files, no business layer)
Check 'kernel AGENTS.md'        (Test-Path "$repo\AGENTS.md")                     'kernel package incomplete - re-download the kernel zip'
Check 'kernel README.md'        (Test-Path "$repo\README.md")                     'kernel package incomplete'
Check 'kernel VERSION'          (Test-Path "$repo\VERSION")                       'kernel package incomplete'
Check 'web panel (kernel-panel)' (Test-Path "$repo\desktop\kernel-panel.html")    'kernel package incomplete'
Check 'web server (kernel-server)' (Test-Path "$repo\desktop\kernel-server.mjs")  'kernel package incomplete'
Check 'skills mount point'      (Test-Path "$repo\.pi\skills")                    'kernel package incomplete - missing .pi\skills'

# 4. Mounts (PI discovery): mount every skill pack found (directories containing SKILL.md)
$srcRoot = "$repo\skills"
if (Test-Path $srcRoot) {
  foreach ($s in (Get-ChildItem $srcRoot -Directory -ErrorAction SilentlyContinue)) {
    $name = $s.Name
    if ($name -like '_*') { continue }
    $f = Join-Path $s.FullName 'SKILL.md'
    if (-not (Test-Path $f)) { continue }
    if (-not (Test-Path "$repo\.pi\skills\$name\SKILL.md")) {
      New-Item -ItemType Directory -Force -Path "$repo\.pi\skills\$name" | Out-Null
      Copy-Item $f "$repo\.pi\skills\$name\SKILL.md" -Force
      Write-Output "[FIX]  mounted $name -> .pi\skills\"
    } else { Write-Output "[OK]   mounted $name" }
  }
} else {
  $mounted = @(Get-ChildItem "$repo\.pi\skills" -Directory -ErrorAction SilentlyContinue)
  Write-Output ("[OK]   skills mount point: .pi\skills ({0} mounted)" -f $mounted.Count)
}
if ($Repair) {
  foreach ($s in (Get-ChildItem $srcRoot -Directory -ErrorAction SilentlyContinue)) {
    $src = $s.FullName; $name = $s.Name
    if ($name -like '_*') { continue }
    if (Test-Path "$src\SKILL.md") {
      New-Item -ItemType Directory -Force -Path "$repo\.pi\skills\$name" | Out-Null
      Copy-Item "$src\SKILL.md" "$repo\.pi\skills\$name\SKILL.md" -Force
      Write-Output "[REPAIR] re-mounted $name"
    }
  }
}

# 5. Desktop shortcuts
New-Item -ItemType Directory -Force -Path "$repo\desktop" | Out-Null
foreach ($n in 'AdventureRetailAgent.cmd','AR-Panel.cmd') {
  if (Test-Path "$repo\desktop\$n") { Copy-Item "$repo\desktop\$n" (Join-Path $desk $n) -Force }
}
Check 'desktop shortcuts' ((Test-Path (Join-Path $desk 'AdventureRetailAgent.cmd')) -and (Test-Path (Join-Path $desk 'AR-Panel.cmd'))) 'run from repo desktop\ folder manually'

# 6. Model channel
$listen = Get-NetTCPConnection -LocalPort 3425 -State Listen -ErrorAction SilentlyContinue
if ($listen) { Write-Output '[OK]   model channel: magpie :3425 LISTENING' }
else {
  Write-Output '[WARN] model channel: magpie :3425 not running.'
  Write-Output '       -> Option A: start your magpie proxy'
  Write-Output '       -> Option B: run pi, then /login with any provider API key (OpenAI/Anthropic/DeepSeek/...)'
}

Write-Output ''
Write-Output ("=== RESULT: $ok OK / $bad FAIL ===")
if ($bad -eq 0) { Write-Output 'Ready: double-click desktop "AdventureRetailAgent.cmd".' }
else { Write-Output 'Fix the [FAIL] items above, then re-run this installer.' }
