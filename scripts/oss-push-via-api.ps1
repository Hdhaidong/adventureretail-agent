# scripts/oss-push-via-api.ps1 — 经 GitHub Git Data API 推送整树(绕 git 协议阻断;gh CLI 已认证)。
# 用法(host 网络窗口期亦可重跑):powershell -File scripts\oss-push-via-api.ps1 [-Branch oss-release]
# 流程:git ls-files → 逐文件 blob(base64)→ root tree → root commit(干净史)→ 强更 refs/heads/<Branch>。

param(
    [string]$Owner = 'Hdhaidong',
    [string]$Repo = 'adventureretail-agent',
    [string]$Branch = 'main',
    [string]$Message = 'Adventure Retail Agent v3.1.1 — open-source release (MIT)',
    [string]$WorkDir = ''
)

$ErrorActionPreference = 'Stop'
if ($WorkDir) { Set-Location -LiteralPath $WorkDir }
$files = git ls-files
Write-Host "files=$($files.Count)"

function Api($method, $endpoint, $body) {
    if ($body) {
        $tmp = Join-Path $env:TEMP ('ghapi-' + [guid]::NewGuid().ToString('N') + '.json')
        $json = $body | ConvertTo-Json -Depth 8 -Compress
        # PS5.1 UTF8 带 BOM 会被 gh 判为 JSON 解析失败——显式 BOM-less
        [System.IO.File]::WriteAllText($tmp, $json, (New-Object System.Text.UTF8Encoding($false)))
        $out = gh api -X $method $endpoint --input $tmp 2>&1
        Remove-Item $tmp -Force -ErrorAction SilentlyContinue
        if ($LASTEXITCODE -ne 0) { throw "API-FAIL [$endpoint]: $($out | Select-Object -First 2)" }
        return $out
    }
    $out = gh api -X $method $endpoint 2>&1
    if ($LASTEXITCODE -ne 0) { throw "API-FAIL [$endpoint]: $($out | Select-Object -First 2)" }
    return $out
}

$treeEntries = New-Object System.Collections.Generic.List[object]
$i = 0
foreach ($f in $files) {
    $i++
    $bytes = [System.IO.File]::ReadAllBytes((Join-Path (Get-Location) $f))
    $b64 = [Convert]::ToBase64String($bytes)
    $blobSha = $null
    for ($retry = 0; $retry -lt 4; $retry++) {
        try {
            $blobSha = (Api 'POST' "repos/$Owner/$Repo/git/blobs" @{ content = $b64; encoding = 'base64' }) | ConvertFrom-Json
            break
        } catch {
            if ($retry -eq 3) { throw "blob fail x4: $f :: $($_.Exception.Message)" }
            Write-Host "  [retry $($retry+1)] $f"
            Start-Sleep -Seconds (3 * ($retry + 1))
        }
    }
    $treeEntries.Add(@{ path = $f; mode = '100644'; type = 'blob'; sha = $blobSha.sha })
    Start-Sleep -Milliseconds 200
    if ($i % 25 -eq 0) { Write-Host "  blobs $i/$($files.Count)" }
}

$treeSha = (Api 'POST' "repos/$Owner/$Repo/git/trees" @{ tree = $treeEntries }) | ConvertFrom-Json
$commitSha = (Api 'POST' "repos/$Owner/$Repo/git/commits" @{ message = $Message; tree = $treeSha.sha }) | ConvertFrom-Json
# 空仓:PATCH ref 409/404 → 改 POST 创建 ref
try {
    Api 'PATCH' "repos/$Owner/$Repo/git/refs/heads/$Branch" @{ sha = $commitSha.sha; force = $true } | Out-Null
} catch {
    Api 'POST' "repos/$Owner/$Repo/git/refs" @{ ref = "refs/heads/$Branch"; sha = $commitSha.sha } | Out-Null
}
Write-Host "[ok] pushed tree=$($treeSha.sha.Substring(0,8)) commit=$($commitSha.sha.Substring(0,8)) → $Owner/$Repo@$Branch"

