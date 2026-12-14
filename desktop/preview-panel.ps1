Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form = New-Object System.Windows.Forms.Form
$form.Text = "Adventure Retail Agent - Panel Layout Preview"
$form.Size = New-Object System.Drawing.Size(900, 620)
$form.StartPosition = "CenterScreen"

$panel = New-Object System.Windows.Forms.Panel
$panel.Size = New-Object System.Drawing.Size(880, 580)
$panel.Location = New-Object System.Drawing.Point(5, 5)
$panel.BackColor = [System.Drawing.Color]::FromArgb(246,247,249)
$form.Controls.Add($panel)
$panel.Paint.Add({
    param($sender, $e)
    $g = $e.Graphics
    $g.SmoothingMode = "AntiAlias"; $g.TextRenderingHint = "AntiAlias"
    $fT=[System.Drawing.Font]::new("Segoe UI",12,[System.Drawing.FontStyle]::Bold)
    $fN=[System.Drawing.Font]::new("Segoe UI",10)
    $fS=[System.Drawing.Font]::new("Segoe UI",9)
    $fL=[System.Drawing.Font]::new("Segoe UI",11,[System.Drawing.FontStyle]::Bold)
    $wh=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
    $bd=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(16,22,35))
    $ink=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(28,35,48))
    $mut=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(107,116,132))
    $blu=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(15,98,254))
    $grn=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(14,138,77))
    $red=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(192,57,43))
    $yel=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(183,121,31))
    $pl=[System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(227,231,238),1)
    $g.FillRectangle($wh,0,0,880,30)
    $g.FillRectangle($bd,0,0,880,30)
    $g.DrawString("ADVENTURE RETAIL - marketplace-ops",$fL,$wh,10,7)
    $g.DrawString("PROTOTYPE v0.2",$fS,$yel,700,7)
    $g.DrawString("Channel Modules (5)",$fT,$ink,10,40)
    $cards=@(
        @{x=10;y=65;w=270;h=100;title="Home Depot";badge="BASED";bc=$grn;bb=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(230,244,236));items=@("OK 3P China OK; 2026 recruiting","OK UL/ETL + designated warehouse","OK Review 8-12 weeks","BAD Rates: UNVERIFIED")},
        @{x=290;y=65;w=270;h=100;title="Walmart";badge="BASED";bc=$grn;bb=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(230,244,236));items=@("OK No monthly fee; CN portal","OK Commission 15%/12%/5-15%","OK CN/HK entity (non-individual)","WARN WFS rates pending")},
        @{x=570;y=65;w=290;h=100;title="Target";badge="PARTIAL";bc=$yel;bb=[System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(253,243,224));items=@("OK Invite-only + apply URL 12-13","OK Earnings: Q3 non-merch +19.3%","OK Promo 6/23-26; BFCM 11-27/30","BAD Rates: no public list")}
    )
    foreach($c in $cards){
        $g.FillRectangle($wh,$c.x,$c.y,$c.w,$c.h);$g.DrawRectangle($pl,$c.x,$c.y,$c.w,$c.h)
        $g.DrawString($c.title,$fT,$ink,$c.x+10,$c.y+5)
        $bw=$c.badge.Length*7+16;$g.FillRectangle($c.bb,$c.x+$c.w-$bw-8,$c.y+7,$bw,16);$g.DrawString($c.badge,$fS,$c.bc,$c.x+$c.w-$bw-3,$c.y+9)
        $yy=$c.y+28;foreach($it in $c.items){$col=if($it.StartsWith("BAD")){$red}elseif($it.StartsWith("WARN")){$yel}else{$grn};$g.DrawString($it,$fS,$col,$c.x+10,$yy);$yy+=17}
    }
    $g.DrawString("PI DUA Desktop (Dual Engine - Assembled)",$fT,$ink,10,175)
    $engines=@(
        @{x=10;y=200;w=200;h=70;label="L1 Standard (READ)";desc="-t read - no bash - low";border=$blu},
        @{x=220;y=200;w=200;h=70;label="L2 High (WRITE)";desc="-t read,edit,write - high";border=$grn},
        @{x=430;y=200;w=200;h=70;label="Desktop Entry";desc="Double-click .cmd menu";border=$yel},
        @{x=640;y=200;w=220;h=70;label="durable 1.10.0";desc="SQLite - crash recovery";border=$red}
    )
    foreach($e in $engines){
        $g.FillRectangle($wh,$e.x,$e.y,$e.w,$e.h);$g.DrawRectangle([System.Drawing.Pen]::new($e.border,2),$e.x,$e.y,$e.w,$e.h)
        $g.DrawString($e.label,$fT,$ink,$e.x+10,$e.y+8);$g.DrawString($e.desc,$fS,$mut,$e.x+10,$e.y+30)
    }
    $g.FillRectangle([System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255,248,232)),10,280,860,25)
    $g.DrawString("Smoke status: DSH 12 skills OK - PI assembled, smoke pending (alpha) - needs model channel",$fS,$yel,20,285)
    $g.DrawString("Function Modules (11 services, 3 phases)",$fT,$ink,10,315)
    $rows=@(
        @("Onboard","Channel strategy","Comparison + priority","Research + Analyst"),
        @("","Account mgmt","Materials + self-check","Ops Director"),
        @("Listing","Product listing","Title/bullets/attrs","Listing Engineer"),
        @("","IT integration","Integration selection","GAP: no role"),
        @("Operate","Store mgmt","Backend SOP (human)","Listing + Director"),
        @("","Logistics","Fulfilment + returns draft","Dispatch Agent"),
        @("","Pricing","Price monitoring table","Price Sentinel")
    )
    $ry=340
    foreach($r in $rows){
        if($r[0]){$g.DrawString($r[0],$fS,$blu,15,$ry)}
        $g.DrawString($r[1],$fS,$ink,100,$ry);$g.DrawString($r[2],$fS,$mut,280,$ry)
        $rcol=if($r[3]-match "GAP"){$red}else{$mut};$g.DrawString($r[3],$fS,$rcol,520,$ry)
        $g.DrawLine($pl,10,$ry+16,870,$ry+16);$ry+=18
    }
    $g.DrawString("Pricing (skeleton, not priced)",$fT,$ink,10,$ry+15)
    $py=$ry+40;$px=10
    foreach($p in @(@("Starter","1-20 SKU"),@("Standard","21-100 SKU"),@("Premium","100+ SKU"))){
        $g.FillRectangle($wh,$px,$py,270,70);$g.DrawRectangle($pl,$px,$py,270,70)
        $g.DrawString($p[0],$fT,$mut,$px+100,$py+5);$g.DrawString("Y __",$fT,$ink,$px+105,$py+25);$g.DrawString($p[1],$fS,$mut,$px+90,$py+50)
        $px+=290
    }
})
$form.ShowDialog()