# Adventure Retail agent - publish kit (git init/commit + push instructions)
# The agent does NOT hold credentials (red line). You run the push yourself.
# Usage:
#   pwsh -File publish-to-github.ps1 -RepoUrl https://github.com/Hdhaidong/<REPO>.git -Private
# Steps it performs: verify git, init repo if needed, write .gitignore check, commit.
# Steps YOU perform: create the (private) repo on github.com, then run the printed push command.

param(
  [string]$RepoUrl = '',
  [switch]$Private
)

$ErrorActionPreference = 'Stop'
$repo = $PSScriptRoot

# 1. git available?
$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $git) { Write-Output 'FAIL: git not found on PATH. Install git or use GitHub web upload.'; exit 1 }

# 2. already a repo?
if (-not (Test-Path (Join-Path $repo '.git'))) {
  git -C $repo init | Out-Null
  Write-Output 'git init: done'
} else {
  Write-Output 'git repo: already initialized'
}

# 3. safety: _research must be ignored
$gi = Get-Content (Join-Path $repo '.gitignore') -Raw
if ($gi -notmatch '_research') { Write-Output 'WARN: .gitignore missing _research entry - internal material would be published!'; exit 1 }

# 4. commit
git -C $repo add -A
$null = git -C $repo commit -m 'Adventure Retail agent - PI DUA assembly (target-ops v0.1, AGENTS.md, dual-engine launchers)' 2>&1
Write-Output 'git add+commit: done'
git -C $repo log --oneline -1

# 5. remote + push instructions
if ($RepoUrl) {
  $remote = git -C $repo remote 2>$null
  if ($remote -contains 'origin') { git -C $repo remote set-url origin $RepoUrl }
  else { git -C $repo remote add origin $RepoUrl }
  Write-Output ""
  Write-Output 'NEXT (run yourself, agent holds no credentials):'
  Write-Output "  git -C `"$repo`" branch -M main"
  Write-Output "  git -C `"$repo`" push -u origin main"
} else {
  Write-Output ''
  Write-Output 'NEXT: create the repo on github.com (recommended: PRIVATE), then rerun with -RepoUrl https://github.com/Hdhaidong/<name>.git'
}
Write-Output ''
Write-Output 'Public wording (ledger-aligned): "Adventure Retail agent - PI dual-engine assembly. 12 runnable skills (DSH-verified); Target pre-research scope; PI smoke test pending."'
