# Adventure Retail agent - Windows cron registration (OpenWorkers-style scheduled runs)
# Registers per-user Scheduled Tasks that run the agent engine on a cadence, writing outputs to repo.
# No admin needed (per-user tasks). Agent never touches credentials; tasks run with YOUR user.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File register-cron.ps1 -List
#   powershell -ExecutionPolicy Bypass -File register-cron.ps1 -Name AR-WeeklyReport -Engine L2 -Task "生成上周周报包" -Weekly Monday -At 09:00
#   powershell -ExecutionPolicy Bypass -File register-cron.ps1 -Name AR-Quarterly -Engine L1 -Task "季度选品简报" -Monthly Day 1 -At 08:00
#   powershell -ExecutionPolicy Bypass -File register-cron.ps1 -Name AR-WeeklyReport -Unregister

param(
  [switch]$List,
  [switch]$Unregister,
  [string]$Name = 'AR-Cron',
  [ValidateSet('L1','L2')][string]$Engine = 'L1',
  [string]$Task = '',
  [ValidateSet('Daily','Weekly','Monthly')][string]$Cadence = 'Weekly',
  [string]$Weekly = 'Monday',
  [int]$MonthlyDay = 1,
  [string]$At = '09:00'
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $repo 'routes\pi\dua-launchers.ps1'

if ($List) {
  Get-ScheduledTask -TaskName 'AR-*' -ErrorAction SilentlyContinue | ForEach-Object {
    $a = ($_.Actions | Select-Object -First 1).Execute + ' ' + ($_.Actions | Select-Object -First 1).Arguments
    Write-Output ("{0}  [{1}]  {2}" -f $_.TaskName, $_.State, $a)
  }
  if (-not (Get-ScheduledTask -TaskName 'AR-*' -ErrorAction SilentlyContinue)) { Write-Output '(no AR-* tasks registered)' }
  exit 0
}

if ($Unregister) {
  Unregister-ScheduledTask -TaskName $Name -Confirm:$false -ErrorAction SilentlyContinue
  Write-Output ("unregistered: " + $Name)
  exit 0
}

if (-not $Task) { Write-Output 'FAIL: -Task required (or use -List / -Unregister)'; exit 1 }

# cadence -> trigger
$at = Get-Date $At
$trigger = switch ($Cadence) {
  'Daily'   { New-ScheduledTaskTrigger -Daily   -At $at }
  'Weekly'  { New-ScheduledTaskTrigger -Weekly  -At $at -DaysOfWeek $Weekly }
  'Monthly' { New-ScheduledTaskTrigger -Weekly  -At $at -DaysOfWeek Monday | Out-Null; New-ScheduledTaskTrigger -Once -At $at -RepetitionInterval (New-TimeSpan -Days 30) }
}

# action: pwsh/powershell -> dua-launchers -> output captured to repo\runs\
$runDir = Join-Path $repo 'runs'
New-Item -ItemType Directory -Force -Path $runDir | Out-Null
$ps = (Get-Command powershell.exe).Source
$cmd = "-NoProfile -ExecutionPolicy Bypass -File `"$launcher`" -Engine $Engine -Task `"$Task`" *> `"$runDir\{name}-{date}.log`""

$action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -ExecutionPolicy Bypass -Command `"$cmd`""
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName $Name -Action $action -Trigger $trigger -Settings $settings -Description "Adventure Retail agent cron ($Engine)" | Out-Null
Write-Output ("registered: " + $Name + "  [" + $Cadence + " @ " + $At + "]  engine=" + $Engine)
Write-Output ("outputs -> " + $runDir)
Write-Output 'NOTE: cron runs headless; model channel must be available at run time (key configured or magpie up).'
