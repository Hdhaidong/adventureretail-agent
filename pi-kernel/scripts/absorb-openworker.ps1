# scripts/absorb-openworker.ps1 — OpenWorker 源码整体收编(ADR 待补;MIT 许可,保留 LICENSE 与署名)。
# 由 host 在网络窗口期执行一次(本环境 git→github 被重置,已实测;浏览器/VPN 环境可通):
#   powershell -ExecutionPolicy Bypass -File scripts\absorb-openworker.ps1
# 动作:浅克隆 → 去 .git → vendor 到标准仓根 openworker/ → 生成吸收地图(openworker-absorption.json + 控制台摘要)
# 幂等:已存在则跳过(重跑加 -Refresh 强制刷新)。

param(
    [switch]$Refresh,
    [string]$Repo = 'https://github.com/andrewyng/openworker'
)

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$dest = Join-Path $repoRoot 'openworker'

if ((Test-Path $dest) -and -not $Refresh) {
    Write-Host "[skip] $dest 已存在(加 -Refresh 强制刷新)"
    exit 0
}
if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }

$tmp = Join-Path $env:TEMP ('ow-absorb-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
git clone --depth 1 $Repo $tmp
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tmp)) {
    Write-Host '[fatal] clone 失败(网络窗口未开);稍后重试或人工 clone 后手工拷贝'
    exit 1
}
Remove-Item (Join-Path $tmp '.git') -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item -Path (Join-Path $tmp '*') -Destination $dest -Recurse -Force
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue

# 吸收地图:模块清单 + 建议集成相位
$map = @{ vendoredAt = (Get-Date).ToString('o'); repo = $Repo; phases = @(
    @{ phase = 'P1 vendor(本脚本)'; status = 'done'; note = 'MIT 收编,保留 LICENSE/署名' },
    @{ phase = 'P2 Python 环境'; status = 'todo'; note = 'pip install -e .(pyproject 依赖:starlette/httpx/boto3 等)→ boot coworker server' },
    @{ phase = 'P3 双引擎接线'; status = 'todo'; note = '面板代理 /ow → coworker server;决策经我方 decision-review 捕获(事件/桥)' },
    @{ phase = 'P4 治理合流'; status = 'todo'; note = 'coworker 审计/风险事件 → 我方 audit-log/decision-review 统一账本' }
) }
$map | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $repoRoot 'openworker-absorption.json') -Encoding UTF8

$coworkerFiles = (Get-ChildItem (Join-Path $dest 'coworker') -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count
$totalFiles = (Get-ChildItem $dest -Recurse -File | Measure-Object).Count
$totalMb = [Math]::Round((Get-ChildItem $dest -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1MB, 1)
Write-Host "[ok] 收编完成:$dest"
Write-Host "     coworker/ 引擎文件:$coworkerFiles · 总文件:$totalFiles · ${totalMb}MB"
Write-Host '     吸收地图:openworker-absorption.json(P2-P4 待续)'

