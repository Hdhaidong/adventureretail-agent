# Adventure Retail agent - main branch sync via GitHub API (git smart-HTTP blocked networks)
# Mirrors local HEAD's tracked files onto origin/<Branch> as ONE sync commit via gh api.
# Usage: powershell -ExecutionPolicy Bypass -File push-main-via-gh-api.ps1 [-Repo owner/name] [-Branch main] [-Message "..."]
# Requires: gh CLI authenticated (user's own credentials - the agent holds none).

param(
  [string]$Repo = 'Hdhaidong/adventureretail-agent',
  [string]$Branch = 'main',
  [string]$Message = ("main sync from local HEAD {0} (gh api, git push channel blocked)" -f (Get-Date -Format 'yyyy-MM-dd'))
)

$ErrorActionPreference = 'Stop'
$repoDir = Split-Path -Parent $PSScriptRoot

function GhJson($method, $uri, $bodyFile) {
  if ($bodyFile) { return gh api -X $method $uri --input $bodyFile 2>$null | ConvertFrom-Json }
  return gh api $uri 2>$null | ConvertFrom-Json
}

# 1. current remote tip
$remote = gh api "repos/$Repo/branches/$Branch" 2>$null | ConvertFrom-Json
if (-not $remote) { Write-Output "[FAIL] cannot read remote branch $Branch on $Repo"; exit 1 }
$baseSha = $remote.commit.sha
Write-Output ("remote tip : {0} {1}" -f $baseSha.Substring(0,8), $remote.commit.commit.message.Substring(0, [Math]::Min(60, $remote.commit.commit.message.Length)))

# 2. enumerate tracked files (mode + path) from git index
$ls = git -C $repoDir ls-files -s
$entries = @()
$i = 0
foreach ($line in $ls) {
  $i++
  $tabParts = $line -split "`t", 2
  if ($tabParts.Count -lt 2) { continue }
  $mode = ($tabParts[0].Trim() -split '\s+')[0]
  $path = $tabParts[1].Trim()
  $full = Join-Path $repoDir ($path -replace '/', '\')
  if (-not (Test-Path $full)) { Write-Output "[WARN] missing in worktree: $path"; continue }
  $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($full))
  $tmp = New-TemporaryFile
  @{ content = $b64; encoding = 'base64' } | ConvertTo-Json -Compress | Set-Content -Path $tmp -Encoding ASCII
  $blob = gh api -X POST "repos/$Repo/git/blobs" --input $tmp 2>$null | ConvertFrom-Json
  Remove-Item $tmp -Force
  if (-not $blob.sha) { Write-Output "[FAIL] blob upload failed: $path"; exit 1 }
  $entries += @{ path = $path; mode = $mode; type = 'blob'; sha = $blob.sha }
  if ($i % 25 -eq 0) { Write-Output ("  blobs {0}/{1}" -f $i, $ls.Count) }
}
Write-Output ("blobs uploaded : {0}" -f $entries.Count)

# 3. full tree (replaces remote tree - mirror semantics)
$tmpT = New-TemporaryFile
@{ tree = $entries } | ConvertTo-Json -Depth 5 -Compress | Set-Content -Path $tmpT -Encoding ASCII
$tree = gh api -X POST "repos/$Repo/git/trees" --input $tmpT 2>$null | ConvertFrom-Json
Remove-Item $tmpT -Force
if (-not $tree.sha) { Write-Output "[FAIL] tree creation failed"; exit 1 }
Write-Output ("tree           : {0}" -f $tree.sha.Substring(0,8))

# 4. commit with parent = remote tip (fast-forward style)
$tmpC = New-TemporaryFile
@{ message = $Message; tree = $tree.sha; parents = @($baseSha) } | ConvertTo-Json -Depth 5 -Compress | Set-Content -Path $tmpC -Encoding ASCII
$commit = gh api -X POST "repos/$Repo/git/commits" --input $tmpC 2>$null | ConvertFrom-Json
Remove-Item $tmpC -Force
if (-not $commit.sha) { Write-Output "[FAIL] commit creation failed"; exit 1 }
Write-Output ("sync commit    : {0} {1}" -f $commit.sha.Substring(0,8), $Message)

# 5. move branch ref
$tmpR = New-TemporaryFile
@{ sha = $commit.sha; force = $false } | ConvertTo-Json -Compress | Set-Content -Path $tmpR -Encoding ASCII
$ref = gh api -X PATCH "repos/$Repo/git/refs/heads/$Branch" --input $tmpR 2>$null | ConvertFrom-Json
Remove-Item $tmpR -Force
if ($ref.object.sha -eq $commit.sha) { Write-Output ("[OK] {0}/{1} -> {2}" -f $Repo, $Branch, $commit.sha.Substring(0,8)) }
else { Write-Output "[FAIL] ref update:"; $ref | ConvertTo-Json -Depth 3; exit 1 }

