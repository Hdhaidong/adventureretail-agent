Add-Type -AssemblyName System.Drawing
$w=1100;$h=750
$bmp=New-Object System.Drawing.Bitmap($w,$h)
$g=[System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode='AntiAlias'
$g.TextRenderingHint='AntiAlias'

function NewBrush($r,$gg,$b){New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb($r,$gg,$b))}
function NewPen($c,$w2){New-Object System.Drawing.Pen($c,$w2)}

$wh=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$bi=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(28,35,48))
$bm=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(107,116,132))
$bb=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(15,98,254))
$bg=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(14,138,77))
$br=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(192,57,43))
$by=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(183,121,31))
$bd=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(16,22,35))
$pl=New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(227,231,238),1)

$fH=New-Object System.Drawing.Font('Segoe UI',18,[System.Drawing.FontStyle]::Bold)
$fT=New-Object System.Drawing.Font('Segoe UI',13,[System.Drawing.FontStyle]::Bold)
$fN=New-Object System.Drawing.Font('Segoe UI',12)
$fS=New-Object System.Drawing.Font('Segoe UI',10)

$g.FillRectangle($wh,0,0,$w,$h)
$g.FillRectangle($bd,0,0,$w,45)
$g.DrawString('Adventure Retail Agent - PI DUA',$fH,$wh,280,8)

$blueBg=NewBrush 232 244 253
$g.FillRectangle($blueBg,20,55,1060,70)
$g.DrawRectangle((NewPen $blu 2),20,55,1060,70)
$g.DrawString('Desktop: AdventureRetailAgent.cmd (menu) + AR-Panel.cmd (native panel)',$fT,$bi,35,68)
$g.DrawString('Double-click to launch. Real desktop: D:\Users\HD\Desktop',$fN,$bm,35,95)

$engBg=NewBrush 232 244 253
$g.FillRectangle($engBg,20,135,520,90)
$g.DrawRectangle((NewPen $blu 2),20,135,520,90)
$g.DrawString('L1 Standard Engine (READ-ONLY)',$fT,$bb,35,145)
$g.DrawString('-t read - no write - no bash - no session',$fN,$bm,35,170)
$g.DrawString('Intel / Q&A / Self-check',$fS,$bm,35,195)

$grnBg=NewBrush 232 245 233
$g.FillRectangle($grnBg,560,135,520,90)
$g.DrawRectangle((NewPen $bg 2),560,135,520,90)
$g.DrawString('L2 High Engine (MATERIAL WRITE)',$fT,$bg,575,145)
$g.DrawString('-t read,edit,write - no bash - session',$fN,$bm,575,170)
$g.DrawString('Pre-research / Launch packs / Ops packs',$fS,$bm,575,195)

$redBg=NewBrush 253 234 234
$g.FillRectangle($redBg,20,235,1060,35)
$g.DrawString('RED LINE: no bash (both engines) - write boundary = workspace materials only - backend ops = human task list',$fT,$br,30,242)

$yelBg=NewBrush 255 248 232
$g.FillRectangle($yelBg,20,280,1060,180)
$g.DrawRectangle((NewPen $by 2),20,280,1060,180)
$g.DrawString('Business Layer: 12 runnable skills (4 platform agents)',$fT,$by,35,290)

$g.FillRectangle($wh,35,320,245,55);$g.DrawRectangle($pl,35,320,245,55)
$g.DrawString('target-ops v0.3',$fT,$bi,45,328)
$g.DrawString('Target Plus - invite-only - pre-research',$fS,$bm,45,352)
$g.FillRectangle($wh,295,320,245,55);$g.DrawRectangle($pl,295,320,245,55)
$g.DrawString('walmart-ops v0.1',$fT,$bi,305,328)
$g.DrawString('Commission tiers - no 3P onboarding',$fS,$bm,305,352)
$g.FillRectangle($wh,555,320,245,55);$g.DrawRectangle($pl,555,320,245,55)
$g.DrawString('homedepot-ops v0.1',$fT,$bi,565,328)
$g.DrawString('Auth first - PIM strict',$fS,$bm,565,352)
$g.FillRectangle($wh,815,320,245,55);$g.DrawRectangle($pl,815,320,245,55)
$g.DrawString('wayfair-ops v0.1',$fT,$bi,825,328)
$g.DrawString('Wholesale pricing - bulky items',$fS,$bm,825,352)

$g.DrawString('Base: marketplace-ops (5 channels) - ecom-ops-{us,ca,au} - buyer-pool - supplier x2 - xiaohongshu - spec v1.0',$fS,$bm,35,388)
$g.DrawString('ALL DSH load-tested (12 = ledger sole count)',$fT,$bg,35,410)

$grayBg=NewBrush 240 240 240
$g.FillRectangle($grayBg,20,470,1060,130)
$g.DrawRectangle((NewPen ([System.Drawing.Color]::Gray) 2),20,470,1060,130)
$g.DrawString('Runtime Layer',$fT,$bi,35,480)

$g.FillRectangle($wh,35,505,330,80);$g.DrawRectangle($pl,35,505,330,80)
$g.DrawString('earendil-works/pi 1.3.0',$fT,$bi,45,515)
$g.DrawString('MIT - TypeScript - Agent Skills spec',$fN,$bm,45,540)
$g.DrawString('.pi/skills/ discovery - /skill: loading',$fS,$bm,45,560)

$g.FillRectangle($wh,385,505,330,80);$g.DrawRectangle($pl,385,505,330,80)
$g.DrawString('pi-durable 1.10.0',$fT,$bi,395,515)
$g.DrawString('SQLite - crash recovery - task graph - cron',$fN,$bm,395,540)
$g.DrawString('Experimental - keyless selftest OK',$fS,$by,395,560)

$g.FillRectangle($wh,735,505,325,80);$g.DrawRectangle($pl,735,505,325,80)
$g.DrawString('magpie :3425',$fT,$bi,745,515)
$g.DrawString('Model channel (multi-provider)',$fN,$bm,745,540)
$g.DrawString('NOT RUNNING - model key required',$fS,$br,745,560)

$purpBg=NewBrush 243 229 245
$g.FillRectangle($purpBg,20,610,1060,70)
$g.DrawRectangle((NewPen ([System.Drawing.Color]::FromArgb(142,36,170)) 2),20,610,1060,70)
$purpT=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(106,27,154))
$g.DrawString('Routes: DSH (12 skills load-tested, native governance) | PI DUA (assembled, alpha) | claude-code (not started)',$fT,$purpT,35,635)

$grnBg2=NewBrush 232 245 233
$g.FillRectangle($grnBg2,20,690,1060,45)
$g.DrawRectangle((NewPen $bg 2),20,690,1060,45)
$g.DrawString('Published: pi-kernel v2.1.0 (kernel zip uploaded) - adventure-retail-agent v2.0.0 (facts zip uploaded) - SHA256 OK',$fT,$bg,35,705)

$out='C:\Users\HD\adventure-retail\docs\system-architecture.png'
$bmp.Save($out,[System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose();$bmp.Dispose()
Write-Output "saved: $out"
