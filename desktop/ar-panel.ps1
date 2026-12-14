# Adventure Retail Agent - Native Panel v1.1 (WinForms, live status + session log tail)
# Live: capability count, three-way sync, mounts, model channel, git, session activity, session log tail (5s auto-refresh).
# Usage:
#   powershell -File ar-panel.ps1            -> native window
#   powershell -File ar-panel.ps1 -NoGui     -> print status table to console (testable)
param([switch]$NoGui)

$repo  = 'C:\Users\HD\adventure-retail'
$piCli = 'C:\Users\HD\.pi\agent\bin\pi.ps1'

function Get-LatestSession {
  $latest = $null
  foreach ($dir in 'C:\Users\HD\.pi\agent\sessions', "$repo\.pi\sessions") {
    $f = Get-ChildItem $dir -Recurse -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($f -and (-not $latest -or $f.LastWriteTime -gt $latest.LastWriteTime)) { $latest = $f }
  }
  return $latest
}

function Get-StatusData {
  $d = [ordered]@{}

  $cv = Get-Content 'D:\AppMigrated\pi\agent\install\current-version' -ErrorAction SilentlyContinue
  $d['PI runtime'] = if ($cv) { "pi $cv" } else { 'PI not found' }

  $listen = Get-NetTCPConnection -LocalPort 3425 -State Listen -ErrorAction SilentlyContinue
  $d['Model channel'] = if ($listen) { 'magpie :3425 LISTENING' } else { 'magpie :3425 down (configure /login or start magpie)' }

  $ledger = Get-Content 'C:\Users\HD\.dsh\skills\adventure-retail\capability-ledger.md' -Encoding UTF8 -ErrorAction SilentlyContinue
  $ms = [regex]::Matches(($ledger -join "`n"), '(\d+)\s*个已可运行')
  $d['Capability'] = if ($ms.Count -gt 0) { "$($ms[$ms.Count-1].Groups[1].Value) runnable skills (ledger)" } else { 'ledger not readable' }

  $packs = @()
  foreach ($s in 'target-ops','walmart-ops','homedepot-ops') {
    $f = "$repo\skills\$s\SKILL.md"
    if (Test-Path $f) {
      $v = [regex]::Match((Get-Content $f -Raw), 'version:\s*v([0-9.]+)').Groups[1].Value
      $dsh = Test-Path "C:\Users\HD\.dsh\skills\$s\SKILL.md"
      $piM = Test-Path "$repo\.pi\skills\$s\SKILL.md"
      $sync = 'fact only'
      if ($dsh -and $piM) {
        $h1 = (Get-FileHash $f).Hash; $h2 = (Get-FileHash "C:\Users\HD\.dsh\skills\$s\SKILL.md").Hash; $h3 = (Get-FileHash "$repo\.pi\skills\$s\SKILL.md").Hash
        $sync = if ($h1 -eq $h2 -and $h1 -eq $h3) { '3-way OK' } else { 'SYNC MISMATCH' }
      } elseif ($dsh) { $sync = 'dsh only' } elseif ($piM) { $sync = 'pi only' }
      $packs += "$s v$v [$sync]"
    } else { $packs += "$s not built" }
  }
  $d['Platform packs'] = $packs -join '  |  '

  $mounted = (Get-ChildItem "$repo\.pi\skills" -Directory -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name) -join ', '
  $d['.pi/skills mounted'] = if ($mounted) { $mounted } else { '(none)' }

  $log = git -C $repo log --oneline -1 2>$null
  $dirty = (git -C $repo status --short 2>$null | Measure-Object -Line).Lines
  $d['git'] = if ($log) { "$log  (dirty: $dirty)" } else { 'no repo' }

  $d['Desktop entry'] = "$(Test-Path 'D:\Users\HD\Desktop\AdventureRetailAgent.cmd')  panel-html: $(Test-Path "$repo\prototype\index.html")"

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

$data = Get-StatusData

if ($NoGui) {
  $data.GetEnumerator() | ForEach-Object { '{0,-22}: {1}' -f $_.Key, $_.Value }
  exit 0
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Adventure Retail Agent - Native Panel v1.1'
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
    if ($kv.Value -match 'MISMATCH|down|not built|not found|NOT') { $row.ForeColor = [System.Drawing.Color]::Firebrick }
    elseif ($kv.Value -match 'OK|LISTENING|runnable|True') { $row.ForeColor = [System.Drawing.Color]::ForestGreen }
    $list.Items.Add($row) | Out-Null
  }
  $logBox.Text = '--- session log tail (latest, auto 5s) ---' + "`r`n" + (Get-SessionLogTail)
  $logBox.SelectionStart = $logBox.Text.Length; $logBox.ScrollToCaret()
}
Refresh-All

# Live: 5s poll (safety net) + FileSystemWatcher push (SSE-style: file change -> instant refresh)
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
$watchTimer.Interval = 20000   # re-attach watcher if the latest session file moved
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
$btnSmoke.Text = 'Smoke (target-ops)'; $btnSmoke.Size = New-Object System.Drawing.Size(150, 32); $btnSmoke.Location = New-Object System.Drawing.Point(390, 520)
$btnSmoke.Add_Click({ Start-Engine 'L1' 'Load target-ops skill. Reply with its role definition table only.' })

$btnPanel = New-Object System.Windows.Forms.Button
$btnPanel.Text = 'HTML dashboard v0.2'; $btnPanel.Size = New-Object System.Drawing.Size(180, 32); $btnPanel.Location = New-Object System.Drawing.Point(15, 560)
$btnPanel.Add_Click({ Start-Process (Join-Path $repo 'prototype\index.html') })

$form.Controls.AddRange(@($list, $logBox, $btnRefresh, $btnL1, $btnL2, $btnSmoke, $btnPanel))
[void]$form.ShowDialog()
