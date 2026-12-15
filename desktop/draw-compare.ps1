Add-Type -AssemblyName System.Drawing
$w=1200;$h=850
$bmp=New-Object System.Drawing.Bitmap($w,$h)
$g=[System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode='AntiAlias';$g.TextRenderingHint='AntiAlias'

$wh=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
$bi=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(28,35,48))
$bm=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(107,116,132))
$bb=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(15,98,254))
$bg=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(14,138,77))
$br=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(192,57,43))
$by=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(183,121,31))
$bd=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(16,22,35))
$bp=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(106,27,154))
$pl=[System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(227,231,238),1)
$fH=[System.Drawing.Font]::new('Segoe UI',16,[System.Drawing.FontStyle]::Bold)
$fT=[System.Drawing.Font]::new('Segoe UI',12,[System.Drawing.FontStyle]::Bold)
$fN=[System.Drawing.Font]::new('Segoe UI',11)
$fS=[System.Drawing.Font]::new('Segoe UI',10)
$fX=[System.Drawing.Font]::new('Segoe UI',9)

$g.FillRectangle($wh,0,0,$w,$h)
$g.FillRectangle($bd,0,0,$w,40)
$g.DrawString('Panel UI Comparison: Adventure Retail agent vs ChatGPT Desktop vs OpenWorkers vs DSH',$fH,$wh,150,8)

# Column headers
$cols = @(
  @{x=150; name='Adventure Retail agent'; sub='PI DUA kernel v2.1.0'; color=$bb},
  @{x=400; name='ChatGPT Desktop'; sub='OpenAI'; color=$bg},
  @{x=650; name='OpenWorkers'; sub='open-source runtime'; color=$by},
  @{x=900; name='DeepSeek Harness'; sub='DSH agent'; color=$bp}
)
$colW = 245
foreach ($c in $cols) {
  $g.FillRectangle([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(240,243,248)), $c.x, 50, $colW, 45)
  $g.DrawString($c.name, $fT, $c.color, $c.x+10, 55)
  $g.DrawString($c.sub, $fS, $bm, $c.x+10, 76)
}

# Feature rows
$features = @(
  @{dim='UI Form'; scores=@('Astravia sidebar 4+4 + routes (v1.1)','Native chat GUI','Web dashboard + SSE logs','Web GUI')},
  @{dim='Model Channel'; scores=@('Multi-provider (any)','Built-in (zero config)','Self-hosted proxy','DeepSeek bound')},
  @{dim='Permission System'; scores=@('Whitelist + AGENTS.md','Cloud sandbox','V8 isolate','Native sandbox+approval')},
  @{dim='Persistence'; scores=@('pi-durable 1.10.0 SQLite','Cloud memory','PostgreSQL + D1','Session files')},
  @{dim='Crash Recovery'; scores=@('Task checkpoint + resume','Auto (cloud)','Durable execution','Session resume')},
  @{dim='Scheduled Tasks'; scores=@('durable cron (Automation UI)','Cloud crons','Worker crons','schedule_create')},
  @{dim='Multi-agent'; scores=@('Task graph v2 + Swarm (script)','Agent mode','N/A (infra)','Native subagents')},
  @{dim='Skill Ecosystem'; scores=@('12 skills (DSH verified)','GPTs/plugins','N/A','Same Agent Skills spec')},
  @{dim='Business Data'; scores=@('Channel facts + dates','Generic','N/A','Same facts')},
  @{dim='Data Sovereignty'; scores=@('Local (SQLite/files)','Cloud','Self-hosted','Local+cloud')},
  @{dim='Installer'; scores=@('NSIS exe + auto-mount','Native installer','Docker/k8s','AppImage (unsigned)')},
  @{dim='Signing'; scores=@('Unsigned (trial; no cert)','Signed','Unsigned','Unsigned')},
  @{dim='Open Source Base'; scores=@('pi (MIT)','Proprietary','MIT','MIT (deepseek-harness)')}
)

$y = 105
$rowH = 38
foreach ($f in $features) {
  # dimension label
  $g.DrawString($f.dim, $fS, $bi, 20, $y+10)
  # scores per column
  for ($i = 0; $i -lt 4; $i++) {
    $x = $cols[$i].x + 8
    $score = $f.scores[$i]
    $color = $bm
    if ($score -match '^(Native|Built-in|Cloud|Auto)') { $color = $bg }
    elseif ($score -match '^(Multi|durable|Task graph|pi-|Local|One|Flow|Whitelist|NSIS)') { $color = $bb }
    elseif ($score -match '^(N/A|Unsigned|DeepSeek bound|Generic)') { $color = $br }
    $g.DrawString($score, $fN, $color, $x, $y+8)
  }
  $y += $rowH
  if ($y -lt 590) { $g.DrawLine($pl, 20, $y, 1180, $y) }
}

# Legend
$y += 10
$g.DrawString('Color: ', $fT, $bi, 20, $y+5)
$g.DrawString('Blue = AR advantage', $fN, $bb, 80, $y+5)
$g.DrawString('Green = Competitor advantage', $fN, $bg, 230, $y+5)
$g.DrawString('Red = AR gap/limitation', $fN, $br, 465, $y+5)
$g.DrawString('Gray = Neutral', $fN, $bm, 665, $y+5)

# Summary boxes
$y += 35
$summary = @(
  @{x=20; title='AR Kernel Advantage'; items=@('Provider-neutral models','durable persistence','Business skill packs','Data sovereignty','Task graph (keyless E2E)','NSIS installer (v0.7.3 trial)'); color=$bb},
  @{x=310; title='ChatGPT Advantage'; items=@('Zero config','Native GUI','Voice/multimodal','Account sync','Auto-update','Signed installer'); color=$bg},
  @{x=600; title='OpenWorkers Advantage'; items=@('SSE log streaming','Multi-tenant','Cron scheduling','V8 isolation','HTTP endpoints','PostgreSQL/D1'); color=$by},
  @{x=890; title='DSH Advantage'; items=@('Native sandbox+approval','Native subagents','Office suite','Web search/fetch','Web GUI','schedule_create'); color=$bp}
)
$boxH = 130
foreach ($s in $summary) {
  $g.FillRectangle($wh, $s.x, $y, 280, $boxH)
  $g.DrawRectangle($pl, $s.x, $y, 280, $boxH)
  $g.DrawString($s.title, $fT, $s.color, $s.x+10, $y+5)
  $iy = $y + 28
  foreach ($item in $s.items) {
    $g.DrawString('+ ' + $item, $fS, $bi, $s.x+15, $iy)
    $iy += 16
  }
}

# Bottom conclusion
$y += $boxH + 15
$g.FillRectangle([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255,248,232)), 20, $y, 1160, 50)
$g.DrawString('Conclusion (2026-12-15, panel v1): AR = provider-neutral + durable + business skills + Astravia 4+4 sidebar. Gaps = theme contract, auto-update, sandbox UX; trial unsigned.', $fN, $by, 30, $y+15)
$g.DrawString('Dual-route strategy: DSH for governance-heavy clients, PI DUA for freedom/privacy/self-hosted. Same 12 skills both routes.', $fS, $bm, 30, $y+35)

$out = 'C:\Users\HD\adventure-retail\docs\competitor-panel-comparison.png'
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Output "saved: $out"
