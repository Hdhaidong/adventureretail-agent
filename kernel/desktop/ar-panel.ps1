# Adventure Retail Agent - Native Panel v2.0 (kernel edition, business-free)
# Live: PI runtime, kernel version, model channel, mounted skill packs, web panel, git, session activity.
# Status comes from the RUNTIME ONLY (local mounts + VERSION file) - no business ledger, no pack names hard-coded.
# Usage:
#   powershell -File ar-panel.ps1            -> native window
#   powershell -File ar-panel.ps1 -NoGui     -> print status table to console (testable)
param([switch]$NoGui)

$repo = Split-Path -Parent $PSScriptRoot
if ($env:AR_REPO) { $repo = $env:AR_REPO }
$piCli = @((Join-Path $repo '.pi\agent\bin\pi.ps1'), (Join-Path $env:USERPROFILE '.pi\agent\bin\pi.ps1')) |
  Where-Object { Test-Path $_ } | Select-Object -First 1

function Get-LatestSession {
  $latest = $null
  foreach ($dir in (Join-Path $repo '.pi\sessions')) {
    $f = Get-ChildItem $dir -Recurse -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($f -and (-not $latest -or $f.LastWriteTime -gt $latest.LastWriteTime)) { $latest = $f }
  }
  return $latest
}

function Test-WebPanel {
  return [bool](Get-NetTCPConnection -LocalPort 8901 -State Listen -ErrorAction SilentlyContinue)
}

function Get-StatusData {
  $d = [ordered]@{}

  $cv = Get-Content 'D:\AppMigrated\pi\agent\install\current-version' -ErrorAction SilentlyContinue
  $d['PI runtime'] = if ($cv) { "pi $($cv -join '')" } else { 'PI not found' }

  $kernel = if (Test-Path (Join-Path $repo 'VERSION')) { (Get-Content (Join-Path $repo 'VERSION') -TotalCount 1).Trim() } else { '?' }
  $d['Kernel version'] = "v$kernel (VERSION file)"

  $listen = Get-NetTCPConnection -LocalPort 3425 -State Listen -ErrorAction SilentlyContinue
  $d['Model channel'] = if ($listen) { 'local proxy :3425 LISTENING' } else { 'local proxy :3425 down (configure /login or start proxy)' }

  $packs = Get-ChildItem (Join-Path $repo '.pi\skills') -Directory -ErrorAction SilentlyContinue
  $d['Mounted skill packs'] = if ($packs) { "{0}: {1}" -f $packs.Count, (($packs | Select-Object -ExpandProperty Name) -join ', ') } else { '(none - drop packs into .pi\skills\)' }

  $d['Web panel'] = if (Test-WebPanel) { 'kernel panel running at http://localhost:8901' } else { 'not started (menu [4] or kernel-server.mjs)' }

  $log = git -C $repo log --oneline -1 2>$null
  $dirty = (git -C $repo status --short 2>$null | Measure-Object -Line).Lines
  $d['git'] = if ($log) { "$log  (dirty: $dirty)" } else { '(not a git checkout - normal for extracted package)' }

  $latest = Get-LatestSession
  $d['Agent session'] = if ($latest) { "last activity: $($latest.LastWriteTime.ToString('MM-dd HH:mm:ss'))" } else { 'no sessions yet' }
  return $d
}

function Get-SessionLogTail {
  $latest = Get-LatestSession
  if (-not $latest) { return '(no session files yet - run L1/L2 to create one)' }
  try {
    $lines = Get-Content $latest.FullName -Encoding UTF8 -ErrorAction Stop | Select-Object -Last 10
    if (-not $lines) { return '(empty session file)' }
    return ($lines | ForEach-Object { if ($_.Length -gt 160) { $_.Substring(0, 160) + '...' } else { $_ } }) -join "`n"
  } catch { return "(log read failed: $($_.Exception.Message))" }
}

function Start-Engine([string]$Engine, [string]$Task) {
  Set-Location $repo
  $tools = if ($Engine -eq 'L1') { 'read' } else { 'read,edit,write' }
  $extra = if ($Engine -eq 'L1') { @('--no-session','--thinking','low') } else { @('--session-dir',(Join-Path $repo '.pi\sessions'),'--thinking','high') }
  $a = @('-a','-t',$tools) + $extra
  if ($Task) { $a += $Task }
  & $piCli @a
}

function Start-WebPanel {
  if (-not (Test-WebPanel)) {
    $ks = Join-Path $PSScriptRoot 'kernel-server.mjs'
    if (Test-Path $ks) { Start-Process 'node' -ArgumentList ('"{0}"' -f $ks) -WorkingDirectory $repo -WindowStyle Hidden; Start-Sleep -Seconds 1 }
  }
  Start-Process 'http://localhost:8901'
}

$data = Get-StatusData

if ($NoGui) {
  $data.GetEnumerator() | ForEach-Object { '{0,-22}: {1}' -f $_.Key, $_.Value }
  exit 0
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Adventure Retail Agent - Native Panel v2.0 (kernel)'
$form.Size = New-Object System.Drawing.Size(650, 700)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'

$list = New-Object System.Windows.Forms.ListView
$list.View = 'Details'; $list.FullRowSelect = $true
$list.Size = New-Object System.Drawing.Size(610, 270); $list.Location = New-Object System.Drawing.Point(15, 15)
$list.Columns.Add('Item', 150) | Out-Null
$list.Columns.Add('Status', 440) | Out-Null

$logBox = New-Object System.Windows.Forms.TextBox
$logBox.Multiline = $true; $logBox.ReadOnly = $true
$logBox.Font = New-Object System.Drawing.Font('Consolas', 8.25)
$logBox.Size = New-Object System.Drawing.Size(610, 210); $logBox.Location = New-Object System.Drawing.Point(15, 300)
$logBox.ScrollBars = 'Vertical'
$logBox.BackColor = [System.Drawing.Color]::White

function Refresh-All {
  $list.Items.Clear()
  foreach ($kv in (Get-StatusData).GetEnumerator()) {
    $row = New-Object System.Windows.Forms.ListViewItem($kv.Key)
    $row.SubItems.Add([string]$kv.Value) | Out-Null
    if ($kv.Value -match 'down|not started|not found|MISMATCH|FAIL') { $row.ForeColor = [System.Drawing.Color]::Firebrick }
    elseif ($kv.Value -match 'OK|LISTENING|running|True') { $row.ForeColor = [System.Drawing.Color]::ForestGreen }
    $list.Items.Add($row) | Out-Null
  }
  $logBox.Text = '--- session log tail (latest, auto 5s) ---' + "`r`n" + (Get-SessionLogTail)
  $logBox.SelectionStart = $logBox.Text.Length; $logBox.ScrollToCaret()
}
Refresh-All

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 5000
$timer.Add_Tick({ Refresh-All })
$timer.Start()

$script:watcher = $null
function Attach-Watcher {
  $latest = Get-LatestSession
  if (-not $latest) { return }
  $dir = $latest.DirectoryName
  if ($script:watcher -and $script:watcher.Path -eq $dir) { return }
  if ($script:watcher) { $script:watcher.Dispose(); $script:watcher = $null }
  $w = New-Object System.IO.FileSystemWatcher
  $w.Path = $dir; $w.Filter = '*.*'
  $w.EnableRaisingEvents = $true
  Register-ObjectEvent $w Changed -Action { $form.BeginInvoke([Action]{ Refresh-All }) } | Out-Null
  Register-ObjectEvent $w Created -Action { $form.BeginInvoke([Action]{ Refresh-All }) } | Out-Null
  $script:watcher = $w
}
Attach-Watcher
$watchTimer = New-Object System.Windows.Forms.Timer
$watchTimer.Interval = 20000
$watchTimer.Add_Tick({ Attach-Watcher })
$watchTimer.Start()

$btnRefresh = New-Object System.Windows.Forms.Button
$btnRefresh.Text = 'Refresh'; $btnRefresh.Size = New-Object System.Drawing.Size(115, 32); $btnRefresh.Location = New-Object System.Drawing.Point(15, 520)
$btnRefresh.Add_Click({ Refresh-All })

$btnL1 = New-Object System.Windows.Forms.Button
$btnL1.Text = 'Start L1 (read)'; $btnL1.Size = New-Object System.Drawing.Size(115, 32); $btnL1.Location = New-Object System.Drawing.Point(140, 520)
$btnL1.Add_Click({ Start-Engine 'L1' '' })

$btnL2 = New-Object System.Windows.Forms.Button
$btnL2.Text = 'Start L2 (write)'; $btnL2.Size = New-Object System.Drawing.Size(115, 32); $btnL2.Location = New-Object System.Drawing.Point(265, 520)
$btnL2.Add_Click({ Start-Engine 'L2' '' })

$btnSmoke = New-Object System.Windows.Forms.Button
$btnSmoke.Text = 'Smoke (mounted)'; $btnSmoke.Size = New-Object System.Drawing.Size(150, 32); $btnSmoke.Location = New-Object System.Drawing.Point(390, 520)
$btnSmoke.Add_Click({
  $pack = Get-ChildItem (Join-Path $repo '.pi\skills') -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($pack) { Start-Engine 'L1' ("Load skill pack '{0}' via /skill:{0}. Reply with its SKILL.md title and version only." -f $pack.Name) }
})

$btnWeb = New-Object System.Windows.Forms.Button
$btnWeb.Text = 'Web panel (:8901)'; $btnWeb.Size = New-Object System.Drawing.Size(150, 32); $btnWeb.Location = New-Object System.Drawing.Point(15, 560)
$btnWeb.Add_Click({ Start-WebPanel })

$form.Controls.AddRange(@($list, $logBox, $btnRefresh, $btnL1, $btnL2, $btnSmoke, $btnWeb))
[void]$form.ShowDialog()
