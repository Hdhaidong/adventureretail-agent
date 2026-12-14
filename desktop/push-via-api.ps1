# Push files to GitHub via gh api (bypasses git credential helper)
# Uses --input for large payloads. Creates: blobs -> tree -> commit -> ref (branch)

$ErrorActionPreference = 'Continue'
$repo = 'Hdhaidong/adventure-retail-agent'
$branch = 'pi-dua-facts-20261213'
$workDir = 'C:\Users\HD\adventure-retail'
$tmp = [IO.Path]::GetTempFileName()

$files = git -C $workDir ls-files
Write-Output "files to push: $($files.Count)"
$baseSha = gh api "repos/$repo/git/refs/heads/main" --jq '.object.sha'
Write-Output "base SHA: $baseSha"

$treeItems = [System.Collections.ArrayList]::new()
$count = 0; $skipped = 0
foreach ($f in $files) {
  $fullPath = Join-Path $workDir $f
  if (-not (Test-Path $fullPath)) { $skipped++; continue }
  $fSize = (Get-Item $fullPath).Length
  if ($fSize -gt 5MB) { Write-Output "  [SKIP >5MB] $f"; $skipped++; continue }
  $content = [Convert]::ToBase64String([IO.File]::ReadAllBytes($fullPath))
  $body = @{ content = $content; encoding = 'base64' } | ConvertTo-Json -Compress
  [IO.File]::WriteAllText($tmp, $body)
  $blobSha = gh api "repos/$repo/git/blobs" --input $tmp --jq '.sha' 2>$null
  if ($blobSha) {
    [void]$treeItems.Add(@{ path = ($f -replace '\\','/'); mode = '100644'; type = 'blob'; sha = $blobSha })
    $count++
    if ($count % 20 -eq 0) { Write-Output "  blobs: $count..." }
  } else { Write-Output "  [SKIP] $f"; $skipped++ }
}
Write-Output "blobs: $count created, $skipped skipped"

$baseTreeSha = gh api "repos/$repo/git/commits/$baseSha" --jq '.tree.sha'
$treeBody = @{ base_tree = $baseTreeSha; tree = $treeItems } | ConvertTo-Json -Depth 5 -Compress
[IO.File]::WriteAllText($tmp, $treeBody)
$treeSha = gh api "repos/$repo/git/trees" --input $tmp --jq '.sha'
Write-Output "tree: $treeSha"

$commitBody = @{ message = 'Adventure Retail agent - PI DUA facts (12 skills, 4 platform agents, dual engines, durable task graph v2)'; tree = $treeSha; parents = @($baseSha) } | ConvertTo-Json -Compress
[IO.File]::WriteAllText($tmp, $commitBody)
$commitSha = gh api "repos/$repo/git/commits" --input $tmp --jq '.sha'
Write-Output "commit: $commitSha"

$refBody = @{ ref = "refs/heads/$branch"; sha = $commitSha } | ConvertTo-Json -Compress
[IO.File]::WriteAllText($tmp, $refBody)
$ref = gh api "repos/$repo/git/refs" --input $tmp --jq '.ref' 2>$null
Remove-Item $tmp -Force

if ($ref) { Write-Output "SUCCESS: branch '$branch' created with $count files" }
else {
  # ref might already exist - try PATCH to update
  $refBody = @{ sha = $commitSha; force = $true } | ConvertTo-Json -Compress
  [IO.File]::WriteAllText($tmp, $refBody)
  $ref = gh api "repos/$repo/git/refs/heads/$branch" -X PATCH --input $tmp --jq '.ref' 2>$null
  if ($ref) { Write-Output "SUCCESS: branch '$branch' updated with $count files" }
  else { Write-Output "FAIL: could not create or update ref" }
}
Write-Output "URL: https://github.com/$repo/tree/$branch"
