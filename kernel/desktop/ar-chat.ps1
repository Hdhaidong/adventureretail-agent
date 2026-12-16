# Adventureretail agent - GUI shell v1 (chat-style window, one-shot pi calls)
# L1 default (read-only); checkbox switches to L2 (material write). Output appends in-window.
# Prereq: model channel configured. No credentials touched.
param([string]$Tenant = '')

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$repo  = Split-Path -Parent $PSScriptRoot
if ($env:AR_REPO) { $repo = $env:AR_REPO }
$piCli = @((Join-Path $repo '.pi\agent\bin\pi.ps1'), (Join-Path $env:USERPROFILE '.pi\agent\bin\pi.ps1')) | Where-Object { Test-Path $_ } | Select-Object -First 1

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Adventureretail Agent - Chat (GUI shell v1)'
$form.Size = New-Object System.Drawing.Size(720, 560)
$form.StartPosition = 'CenterScreen'

$out = New-Object System.Windows.Forms.TextBox
$out.Multiline = $true; $out.ReadOnly = $true; $out.ScrollBars = 'Vertical'
$out.Font = New-Object System.Drawing.Font('Consolas', 9)
$out.Size = New-Object System.Drawing.Size(690, 380); $out.Location = New-Object System.Drawing.Point(10, 10)
$out.Text = 'Adventureretail Agent ready.' + [Environment]::NewLine + 'Engine: L1 (read-only). Type a task and press Send.'

$in = New-Object System.Windows.Forms.TextBox
$in.Multiline = $true
$in.Size = New-Object System.Drawing.Size(560, 90); $in.Location = New-Object System.Drawing.Point(10, 400)

$l2 = New-Object System.Windows.Forms.CheckBox
$l2.Text = 'L2 (write)'; $l2.Size = New-Object System.Drawing.Size(90, 24); $l2.Location = New-Object System.Drawing.Point(578, 402)

$send = New-Object System.Windows.Forms.Button
$send.Text = 'Send'; $send.Size = New-Object System.Drawing.Size(110, 36); $send.Location = New-Object System.Drawing.Point(578, 432)

function Append-Out([string]$t) {
  $out.AppendText([Environment]::NewLine + '----------------------------------------' + [Environment]::NewLine + $t + [Environment]::NewLine)
  $out.SelectionStart = $out.Text.Length; $out.ScrollToCaret()
}

$send.Add_Click({
  $text = $in.Text.Trim()
  if (-not $text) { return }
  $engine = if ($l2.Checked) { 'L2' } else { 'L1' }
  Append-Out ("[you -> $engine] " + $text)
  $in.Text = ''; $send.Enabled = $false
  try {
    Set-Location $repo
    $tools = if ($engine -eq 'L1') { 'read' } else { 'read,edit,write' }
    $piArgs = @('-a','-t',$tools,'--no-session','--thinking','low','-p',$text)
    if ($Tenant) { $piArgs += @('--session-dir', (Join-Path $repo (Join-Path '.tenants' (Join-Path $Tenant 'sessions')))) }
    $result = (& $piCli @piArgs 2>&1 | Out-String)
    Append-Out ("[agent] " + $result.Trim())
  } catch {
    Append-Out ("[error] " + $_.Exception.Message)
  } finally { $send.Enabled = $true }
})

$form.AcceptButton = $send
$form.Controls.AddRange(@($out, $in, $l2, $send))
[void]$form.ShowDialog()
