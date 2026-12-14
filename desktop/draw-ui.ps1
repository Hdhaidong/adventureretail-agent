Add-Type -AssemblyName System.Drawing
$w=1100;$h=720
$bmp=New-Object System.Drawing.Bitmap($w,$h)
$g=[System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode='AntiAlias';$g.TextRenderingHint='AntiAlias'

# colors
$bg=[System.Drawing.Color]::FromArgb(245,247,250)
$card=[System.Drawing.Color]::White
$side=[System.Drawing.Color]::FromArgb(30,41,59)
$text=[System.Drawing.Color]::FromArgb(30,41,59)
$mut=[System.Drawing.Color]::FromArgb(100,116,139)
$blu=[System.Drawing.Color]::FromArgb(59,130,246)
$grn=[System.Drawing.Color]::FromArgb(16,185,129)
$red=[System.Drawing.Color]::FromArgb(239,68,68)
$yel=[System.Drawing.Color]::FromArgb(245,158,11)
$lne=[System.Drawing.Color]::FromArgb(226,232,240)

# brushes
$bBg=New-Object System.Drawing.SolidBrush($bg)
$bWh=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$bSide=New-Object System.Drawing.SolidBrush($side)
$bInk=New-Object System.Drawing.SolidBrush($text)
$bMut=New-Object System.Drawing.SolidBrush($mut)
$bBlu=New-Object System.Drawing.SolidBrush($blu)
$bGrn=New-Object System.Drawing.SolidBrush($grn)
$bRed=New-Object System.Drawing.SolidBrush($red)
$bYel=New-Object System.Drawing.SolidBrush($yel)
$bLne=New-Object System.Drawing.SolidBrush($lne)
$pLne=New-Object System.Drawing.Pen($lne,1)

# fonts
$fH=New-Object System.Drawing.Font('Segoe UI',16,[System.Drawing.FontStyle]::Bold)
$fT=New-Object System.Drawing.Font('Segoe UI',12,[System.Drawing.FontStyle]::Bold)
$fN=New-Object System.Drawing.Font('Segoe UI',11)
$fS=New-Object System.Drawing.Font('Segoe UI',9)
$fX=New-Object System.Drawing.Font('Segoe UI',8)
$fBig=New-Object System.Drawing.Font('Segoe UI',22,[System.Drawing.FontStyle]::Bold)

# ═══ BACKGROUND ═══
$g.FillRectangle($bBg,0,0,$w,$h)

# ═══ SIDEBAR ═══
$g.FillRectangle($bSide,0,0,200,$h)
$g.DrawString('AR Agent',$fH,$bWh,15,12)
$g.DrawString('PI DUA v1.1',$fS,New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(71,85,105)),15,38)
$navItems=@('📊 Dashboard','🌐 Platforms','⚙️ Dual Engine','⚡ Execute','🔔 Notifications')
$ny=70
for($i=0;$i -lt 5;$i++){
  if($i -eq 0){$g.FillRectangle(New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(59,130,246,40)),0,$ny,200,32);$g.DrawString($navItems[$i],$fN,New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(241,245,249)),15,$ny+7)}
  else{$g.DrawString($navItems[$i],$fN,New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(148,163,184)),15,$ny+7)}
  $ny+=36
}
$g.DrawString('● Model: not set',$fX,New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(239,68,68)),12,$h-45)
$g.DrawString('AR Agent v1.1',$fX,New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(71,85,105)),12,$h-28)

# ═══ MAIN HEADER ═══
$mx=215
$g.DrawString('Dashboard',$fH,$bInk,$mx,15)
$g.FillRectangle(New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(254,226,226)),$w-180,15,150,24)
$g.DrawString('⚠ Model: not set',$fS,New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(220,38,38)),$w-172,19)

# ═══ STAT CARDS (4) ═══
$stats=@(
  @{icon='📦';num='12';label='Skills';icBg=[System.Drawing.Color]::FromArgb(219,234,254)},
  @{icon='🌐';num='4';label='Agents';icBg=[System.Drawing.Color]::FromArgb(220,252,231)},
  @{icon='🧬';num='v2.1.0';label='Kernel';icBg=[System.Drawing.Color]::FromArgb(254,243,199)},
  @{icon='🔑';num='⚠️';label='Model Key';icBg=[System.Drawing.Color]::FromArgb(254,226,226)}
)
$sx=$mx;$sy=55
foreach($s in $stats){
  $g.FillRectangle($bWh,$sx,$sy,200,65)
  $g.FillRectangle(New-Object System.Drawing.SolidBrush($s.icBg),$sx+12,$sy+12,40,40)
  $g.DrawString($s.icon,$fT,New-Object System.Drawing.SolidBrush($s.icBg),$sx+20,$sy+18)
  $g.DrawString($s.num,$fT,$bInk,$sx+60,$sy+12)
  $g.DrawString($s.label,$fX,$bMut,$sx+60,$sy+38)
  $sx+=210
}

# ═══ CHANNEL CARDS (3) ═══
$g.DrawString('🌐 Platform Channels',$fT,$bInk,$mx,140)
$channels=@(
  @{x=$mx;y=165;title='Home Depot';badge='BASED';bc=$grn;items=@('✅ 3P China recruiting 2026','✅ UL/ETL + warehouse','✅ Review 8-12 weeks','❌ Rates: UNVERIFIED');before=$grn},
  @{x=520;y=165;title='Walmart';badge='BASED';bc=$grn;items=@('✅ No fee; CN portal','✅ Commission 15%/12%','✅ CN/HK entity','⚠️ WFS rates pending');before=$grn},
  @{x=775;y=165;title='Target';badge='PARTIAL';bc=$yel;items=@('✅ Invite-only + apply URL','✅ Q3 earnings +19.3%','✅ Promo 6/23-26','❌ Rates: no public list');before=$yel}
)
foreach($ch in $channels){
  $g.FillRectangle($bWh,$ch.x,$ch.y,290,130)
  $g.FillRectangle(New-Object System.Drawing.SolidBrush($ch.before),$ch.x,$ch.y,290,4)
  $g.DrawString($ch.title,$fT,$bInk,$ch.x+12,$ch.y+12)
  $bw=$ch.badge.Length*7+16
  $g.FillRectangle(New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(220,252,231)),$ch.x+290-$bw-10,$ch.y+12,$bw,18)
  $g.DrawString($ch.badge,$fX,New-Object System.Drawing.SolidBrush($ch.bc),$ch.x+290-$bw-5,$ch.y+15)
  $yy=$ch.y+40
  foreach($item in $ch.items){
    $col=if($item.StartsWith('❌')){$bRed}else{$bGrn}
    $g.DrawString($item,$fS,$col,$ch.x+12,$yy);$yy+=20
  }
}

# ═══ DUAL ENGINE (4 cards) ═══
$g.DrawString('⚙️ Dual Engine (PI DUA)',$fT,$bInk,$mx,310)
$engines=@(
  @{x=$mx;y=335;label='L1';title='Standard · Read';desc='Intel / Q&A / Self-check';bg=$blu},
  @{x=460;y=335;label='L2';title='High · Write';desc='Packs / SOP / Reports';bg=$grn},
  @{x=680;y=335;label='🖥️';title='Desktop Entry';desc='Double-click → Menu';bg=$yel},
  @{x=900;y=335;label='≡';title='Durable Layer';desc='SQLite · Task Graph';bg=[System.Drawing.Color]::FromArgb(139,92,246)}
)
foreach($e in $engines){
  $g.FillRectangle($bWh,$e.x,$e.y,190,85)
  $g.FillRectangle(New-Object System.Drawing.SolidBrush($e.bg),$e.x+55,$e.y+10,40,40)
  $g.DrawString($e.label,$fT,$bWh,$e.x+62,$e.y+18)
  $g.DrawString($e.title,$fT,$bInk,$e.x+10,$e.y+55)
  $g.DrawString($e.desc,$fX,$bMut,$e.x+10,$e.y+72)
}

# ═══ EXECUTE AREA ═══
$g.DrawString('⚡ Execute',$fT,$bInk,$mx,435)
$g.FillRectangle($bWh,$mx,460,860,120)
# buttons
$g.FillRectangle(New-Object System.Drawing.SolidBrush($blu),$mx+15,475,180,32)
$g.DrawString('▶ L1 Read-Only',$fS,$bWh,$mx+60,483)
$g.FillRectangle(New-Object System.Drawing.SolidBrush($grn),$mx+210,475,180,32)
$g.DrawString('▶ L2 Write',$fS,$bWh,$mx+270,483)
$g.FillRectangle(New-Object System.Drawing.SolidBrush($yel),$mx+405,475,180,32)
$g.DrawString('🔥 Smoke Test',$fS,$bWh,$mx+455,483)
# output box
$g.FillRectangle(New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(30,41,59)),$mx+15,515,830,50)
$g.DrawString('Ready. Click a button or type a task below.',$fS,New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(148,163,184)),$mx+25,525)

# ═══ HUMAN BOUNDARY ═══
$g.FillRectangle(New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255,251,235)),$mx,595,860,40)
$g.DrawString('🛡️ 人工执行边界：账号注册 · 后台操作 · 下单改价 · 广告投放 —— agent 不持有凭据、不碰支付、不进后台',$fS,New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(146,64,14)),$mx+15,607)

# ═══ NOTIFICATIONS (right side mini) ═══
$nx=$mx+680;$ny2=140
$g.DrawString('🔔 Notifications',$fT,$bInk,$nx,140)
$notifs=@(
  @($grn,'wayfair-ops DSH test PASSED'),
  @($grn,'durable task graph v2 E2E OK'),
  @($grn,'pi-kernel v2.1.0 RELEASED'),
  @($blu,'facts repo v2.0.0 RELEASED'),
  @($yel,'magpie :3425 NOT RUNNING'),
  @($red,'PI smoke: alpha pending')
)
foreach($n in $notifs){
  $g.FillRectangle($bWh,$nx,$ny2,200,30)
  $g.FillEllipse(New-Object System.Drawing.SolidBrush($n[0]),$nx+8,$ny2+11,8,8)
  $g.DrawString($n[1],$fX,$bInk,$nx+22,$ny2+9)
  $ny2+=34
}

# ═══ SAVE ═══
$out='C:\Users\HD\adventure-retail\docs\ui-mockup-final.png'
$bmp.Save($out,[System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose();$bmp.Dispose()
Write-Output "saved: $out ($([math]::Round((Get-Item $out).Length/1KB,1)) KB)"
