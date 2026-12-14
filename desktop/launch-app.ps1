Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Adventure Retail Agent - Kernel'
$form.Size = New-Object System.Drawing.Size(940, 660)
$form.StartPosition = 'CenterScreen'
$form.Icon = [System.Drawing.SystemIcons]::Application
$form.BackColor = [System.Drawing.Color]::FromArgb(16,22,35)

$web = New-Object System.Windows.Forms.WebBrowser
$web.Dock = 'Fill'
$web.ScriptErrorsSuppressed = $true
$web.Navigate('file:///C:/Users/HD/adventure-retail/prototype/index.html')
$form.Controls.Add($web)

[void]$form.ShowDialog()
