# scripts/register-product-task.ps1 — 常驻自启注册(自用部署,ADR 0006)。
# 作用:注册 Windows 计划任务(登录触发)——自动以 serve 模式拉起 Adventure Retail Agent(面板 8902)。
# 红线口径:注册系统任务属宿主操作——本脚本只交付不代跑,由 host 人工执行:
#   powershell -ExecutionPolicy Bypass -File scripts\register-product-task.ps1        (注册)
#   powershell -ExecutionPolicy Bypass -File scripts\register-product-task.ps1 -Remove (移除)
# 频口冲突:8901 已被 data-platform 本地服务占用,本产品固定 8902(与 AdventureRetailAgent.cmd 一致)。

param(
    [switch]$Remove
)

$taskName = 'AdventureRetailAgent'
$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$launcher = Join-Path $repoRoot 'pi-kernel\AdventureRetailAgent.cmd'

if ($Remove) {
    schtasks /Delete /TN $taskName /F 2>$null
    Write-Host "[ok] 已移除计划任务 $taskName"
    exit 0
}

if (-not (Test-Path $launcher)) {
    Write-Host "[fatal] 启动器不存在:$launcher"
    exit 1
}

# 登录触发;隐藏窗口运行 cmd(启动器内含依赖自装 + 开浏览器 + serve 常驻)
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$launcher`"" -WorkingDirectory (Split-Path -Parent $launcher)
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description 'Adventure Retail Agent 常驻自启(serve 8902;ADR 0006)' -Force | Out-Null
Write-Host "[ok] 已注册计划任务 $taskName(登录触发 → $launcher)"
Write-Host '     验证:schtasks /Query /TN AdventureRetailAgent /V'
