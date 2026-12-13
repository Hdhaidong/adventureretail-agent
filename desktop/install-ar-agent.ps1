# Adventure Retail Agent - one-click installer / repairer (pure agent, business packs included)
# Aligns with ChatGPT-desktop "works out of the box" expectation.
# Usage:
#   powershell -ExecutionPolicy Bypass -File install-ar-agent.ps1            (install/verify)
#   powershell -ExecutionPolicy Bypass -File install-ar-agent.ps1 -Repair    (re-mount skills + shortcuts)
# Checks: Node >= 22.19, PI CLI, repo files, mounts, desktop shortcuts, model channel.
# It NEVER touches credentials.

param([switch]$Repair)

$ErrorActionPreference = 'Continue'
$repo  = Split-Path -Parent $PSScriptRoot
$piCli = 'C:\Users\HD\.pi\agent\bin\pi.ps1'
$desk  = [Environment]::GetFolderPath('Desktop')
$ok = 0; $bad = 0
function Check([string]$name, [bool]$cond, [string]$hint) {
  if ($cond) { Write-Output ("[OK]   " + $name); $script:ok++ }
  else { Write-Output ("[FAIL] " + $name + "  -> " + $hint); $script:bad++ }
}

Write-Output '=== Adventure Retail Agent installer ==='

# 1. Node >= 22.19
$nodeOk = $false
try {
  $v = (& node --version 2>$null) -replace '^v',''
  $parts = $v.Split('.'); $nodeOk = ([int]$parts[0] -gt 22) -or ([int]$parts[0] -eq 22 -and ([int]$parts[1] -gt 19 -or ([int]$parts[1] -eq 19)))
  Check ("Node >= 22.19 (found $v)") $nodeOk 'install Node.js 22.19+ from nodejs.org'
} catch { Check 'Node.js' $false 'install Node.js 22.19+ from nodejs.org' }

# 2. PI CLI
Check 'PI CLI (managed install)' (Test-Path $piCli) 'install PI: powershell -c "irm https://pi.dev/install.ps1 | iex"'

# 3. Repo integrity (kernel + facts)
Check 'kernel AGENTS.md (business)'    (Test-Path "$repo\AGENTS.md") 'repo incomplete - re-clone or restore backup'
Check 'kernel AGENTS.md (template)'    (Test-Path "$repo\routes\pi\kernel-AGENTS.md") 'repo incomplete'
Check 'ARCHITECTURE.md'                (Test-Path "$repo\ARCHITECTURE.md") 'repo incomplete'
Check 'skill packs (12 in ledger)'     ((Get-ChildItem "$repo\skills" -Directory -ErrorAction SilentlyContinue | Measure-Object).Count -ge 3) 'repo incomplete'

# 4. Mounts (PI discovery)
foreach ($s in 'target-ops','walmart-ops','homedepot-ops') {
  $f = "$repo\skills\$s\SKILL.md"
  if (Test-Path $f) {
    if (-not (Test-Path "$repo\.pi\skills\$s\SKILL.md")) {
      New-Item -ItemType Directory -Force -Path "$repo\.pi\skills\$s" | Out-Null
      Copy-Item $f "$repo\.pi\skills\$s\SKILL.md" -Force
      Write-Output "[FIX]  mounted $s -> .pi\skills\"
    } else { Write-Output "[OK]   mounted $s" }
  }
}
if ($Repair) {
  foreach ($s in (Get-ChildItem "$repo\skills" -Directory -ErrorAction SilentlyContinue)) {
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
