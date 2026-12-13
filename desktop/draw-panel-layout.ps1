Add-Type -AssemblyName System.Drawing
$w=900;$h=620
$bmp=New-Object System.Drawing.Bitmap($w,$h)
$g=[System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode='AntiAlias';$g.TextRenderingHint='AntiAlias'
$bg=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(246,247,249))
$wh=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
$bd=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(16,22,35))
$ink=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(28,35,48))
$mut=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(107,116,132))
$blu=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(15,98,254))
$grn=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(14,138,77))
$red=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(192,57,43))
$yel=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(183,121,31))
$okBg=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(230,244,236))
$partBg=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(253,243,224))
$stubBg=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(238,240,244))
$bluBg=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(232,244,253))
$redBg=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(253,234,234))
$yelBg=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255,248,232))
$pl=[System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(227,231,238),1)
$fH=[System.Drawing.Font]::new('Segoe UI',11,[System.Drawing.FontStyle]::Bold)
$fT=[System.Drawing.Font]::new('Segoe UI',10,[System.Drawing.FontStyle]::Bold)
$fN=[System.Drawing.Font]::new('Segoe UI',9)
$fS=[System.Drawing.Font]::new('Segoe UI',8)

$g.FillRectangle($bg,0,0,$w,$h)
$g.FillRectangle($bd,0,0,$w,28)
$g.DrawString('ADVENTURE RETAIL - marketplace-ops',$fH,$wh,10,6)
$g.FillRectangle([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(58,42,0)),600,4,140,20)
$g.DrawString('PROTOTYPE v0.2',$fS,$yel,635,8)

$g.DrawString('Channel Modules (5)',$fT,$ink,10,36)

function DrawCh($x,$y,$w2,$h2,$title,$badge,$bc,$bb2,$items){
  $g.FillRectangle($wh,$x,$y,$w2,$h2);$g.DrawRectangle($pl,$x,$y,$w2,$h2)
  $g.DrawString($title,$fT,$ink,$x+8,$y+4)
  $bw=$badge.Length*6+14;$g.FillRectangle($bb2,$x+$w2-$bw-6,$y+5,$bw,15);$g.DrawString($badge,$fS,$bc,$x+$w2-$bw-2,$y+7)
  $yy=$y+24;foreach($it in $items){$col=if($it.StartsWith('X')){$red}elseif($it.StartsWith('W')){$yel}else{$grn};$txt=$it.Substring(2);$g.DrawString($txt,$fS,$col,$x+8,$yy);$yy+=15}
}
DrawCh 10 56 280 85 'Home Depot' 'BASED' $grn $okBg @('OK 3P China; 2026 recruiting','OK UL/ETL + warehouse','OK Review 8-12 weeks','X  Rates: UNVERIFIED')
DrawCh 300 56 280 85 'Walmart' 'BASED' $grn $okBg @('OK No fee; CN portal','OK Commission 15%/12%','OK CN/HK entity','W WFS rates pending')
DrawCh 590 56 290 85 'Target' 'PARTIAL' $yel $partBg @('OK Invite-only + apply URL','OK Q3 non-merch +19.3%','OK Promo 6/23-26','X  Rates: no public list')

DrawCh 10 150 280 80 'Wayfair' 'BASED' $grn $okBg @('OK Dropship; wholesale price','OK CastleGate; bulky items','W  Promo calendar pending')
DrawCh 300 150 280 80 'Macy''s' 'STUB' $mut $stubBg @('X  All fields empty','W  Anchor $75-250 (unverified)')
$g.FillRectangle($bluBg,590,150,290,80);$g.DrawRectangle([System.Drawing.Pen]::new($blu,2),590,150,290,80)
$g.DrawString('PI DUA Desktop',$fT,$blu,600,154);$g.FillRectangle([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(226,240,254)),830,155,40,15);$g.DrawString('alpha',$fS,$blu,838,157)
$g.DrawString('OK kernel pi-kernel v2.1.0',$fS,$ink,600,176);$g.DrawString('OK Dual engine L1/L2 (no bash)',$fS,$ink,600,191);$g.DrawString('WARN Smoke pending (alpha)',$fS,$yel,600,206)

$g.FillRectangle($yelBg,10,240,870,22);$g.DrawString('Smoke: DSH 12 skills OK - PI assembled, smoke pending (alpha) - needs model channel',$fS,$yel,20,244)

$g.DrawString('PI DUA Desktop (Dual Engine)', $fT,$ink,10,272)
$eng=@(@(10,285,'L1 Standard (READ)','-t read - no bash',$blu),@(230,285,'L2 High (WRITE)','-t read,edit,write',$grn),@(450,285,'Desktop Entry','Double-click .cmd',$yel),@(670,285,'durable 1.10.0','SQLite - crash recovery',$red))
foreach($e in $eng){$g.FillRectangle($wh,$e[0],$e[1],210,50);$g.DrawRectangle([System.Drawing.Pen]::new($e[4],2),$e[0],$e[1],210,50);$g.DrawString($e[2],$fT,$ink,$e[0]+8,$e[1]+4);$g.DrawString($e[3],$fS,$mut,$e[0]+8,$e[1]+22)}

$g.DrawString('Function Modules (11 services, 3 phases)',$fT,$ink,10,345)
$rows=@(@('Onboard','Channel strategy','Priority suggestions','Research + Analyst'),@('','Account mgmt','Materials checklist','Ops Director'),@('Listing','Product listing','Title/bullets/attrs','Listing Engineer'),@('','IT integration','Integration selection','GAP: no role'),@('Operate','Store mgmt','Backend SOP (human)','Listing + Director'),@('','Logistics','Fulfilment plan','Dispatch Agent'),@('','Pricing','Price monitoring','Price Sentinel'),@('','Ads','Ad structure + budget','Ads Optimizer'))
$ry=364
foreach($r in $rows){
  if($r[0]){$g.DrawString($r[0],$fS,$blu,15,$ry)}
  $g.DrawString($r[1],$fN,$ink,90,$ry);$g.DrawString($r[2],$fN,$mut,250,$ry)
  $rc=if($r[3]-match 'GAP'){$red}else{$mut};$g.DrawString($r[3],$fS,$rc,480,$ry)
  $g.DrawLine($pl,10,$ry+15,890,$ry+15);$ry+=17
}

$g.DrawString('Pricing (skeleton)',$fT,$ink,10,$ry+8)
$py=$ry+26;$px=10
foreach($p in @(@('Starter','1-20 SKU'),@('Standard','21-100'),@('Premium','100+'))){
  $g.FillRectangle($wh,$px,$py,280,55);$g.DrawRectangle($pl,$px,$py,280,55)
  $g.DrawString($p[0],$fT,$mut,$px+100,$py+4);$g.DrawString('Y __',$fT,$ink,$px+105,$py+20);$g.DrawString($p[1],$fS,$mut,$px+95,$py+38)
  $px+=295
}

$g.FillRectangle($bd,0,$h-22,$w,22)
$g.DrawString('12 runnable skills - kernel pi-kernel v2.1.0 - DSH verified - PI alpha',$fS,[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(154,167,189)),10,$h-17)

$out='C:\Users\HD\adventure-retail\docs\panel-layout.png'
$bmp.Save($out,[System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose();$bmp.Dispose()
Write-Output "saved: $out"
