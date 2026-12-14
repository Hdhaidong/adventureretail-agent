# Render panel UI as PNG image using System.Drawing
Add-Type -AssemblyName System.Drawing

$w = 1200; $h = 1560
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.TextRenderingHint = 'AntiAlias'

# fonts
$f16 = New-Object System.Drawing.Font('Segoe UI', 16, [System.Drawing.FontStyle]::Bold)
$f14 = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Bold)
$f13 = New-Object System.Drawing.Font('Segoe UI', 13)
$f12 = New-Object System.Drawing.Font('Segoe UI', 12, [System.Drawing.FontStyle]::Bold)
$f12n = New-Object System.Drawing.Font('Segoe UI', 12)
$f11 = New-Object System.Drawing.Font('Segoe UI', 11)
$f11b = New-Object System.Drawing.Font('Segoe UI', 11, [System.Drawing.FontStyle]::Bold)
$f10 = New-Object System.Drawing.Font('Segoe UI', 10)
$f10b = New-Object System.Drawing.Font('Segoe UI', 10, [System.Drawing.FontStyle]::Bold)
$f9 = New-Object System.Drawing.Font('Segoe UI', 9)
$f24 = New-Object System.Drawing.Font('Segoe UI', 24, [System.Drawing.FontStyle]::Bold)
$f26 = New-Object System.Drawing.Font('Segoe UI', 26, [System.Drawing.FontStyle]::Bold)
$f10mono = New-Object System.Drawing.Font('Consolas', 10)

# colors
$cDark = [System.Drawing.Color]::FromArgb(16,22,35)
$cWhite = [System.Drawing.Color]::White
$cInk = [System.Drawing.Color]::FromArgb(28,35,48)
$cMuted = [System.Drawing.Color]::FromArgb(107,116,132)
$cBlue = [System.Drawing.Color]::FromArgb(15,98,254)
$cGreen = [System.Drawing.Color]::FromArgb(14,138,77)
$cWarn = [System.Drawing.Color]::FromArgb(183,121,31)
$cRed = [System.Drawing.Color]::FromArgb(192,57,43)
$cLine = [System.Drawing.Color]::FromArgb(227,231,238)
$cBgGray = [System.Drawing.Color]::FromArgb(246,247,249)
$cOkBg = [System.Drawing.Color]::FromArgb(230,244,236)
$cPartBg = [System.Drawing.Color]::FromArgb(253,243,224)
$cStubBg = [System.Drawing.Color]::FromArgb(238,240,244)
$cRedBg = [System.Drawing.Color]::FromArgb(253,234,234)
$cBlueBg = [System.Drawing.Color]::FromArgb(232,244,253)
$cBrush(c) = New-Object System.Drawing.SolidBrush($c)
$penLine = New-Object System.Drawing.Pen($cLine, 1)

function Draw-Card($x, $y, $w, $h, $title, $badgeText, $badgeColor, $badgeBg, $items, $foot) {
  $g.FillRectangle($cBrush($cWhite), $x, $y, $w, $h)
  $g.DrawRectangle($penLine, $x, $y, $w, $h)
  $g.DrawString($title, $f14, $cBrush($cInk), $x+15, $y+12)
  $bw = $badgeText.Length * 8 + 20
  $g.FillRectangle($cBrush($badgeBg), $x+$w-$bw-15, $y+12, $bw, 20)
  $g.DrawString($badgeText, $f10b, $cBrush($badgeColor), $x+$w-$bw-10, $y+15)
  $g.DrawLine($penLine, $x+15, $y+38, $x+$w-15, $y+38)
  $yy = $y+48
  foreach ($item in $items) {
    $g.DrawString($item, $f12n, $cBrush($item.StartsWith('❌') ? $cRed : ($item.StartsWith('⚠') ? $cWarn : ($item.StartsWith('✅') ? $cGreen : $cMuted)))), $x+15, $yy)
    $yy += 22
  }
  if ($foot) { $g.DrawString($foot, $f9, $cBrush($cMuted), $x+15, $y+$h-22) }
}

# ═══ TOP BAR ═══
$g.FillRectangle($cBrush($cDark), 0, 0, $w, 52)
$g.DrawString('ADVENTURE RETAIL · marketplace-ops', $f14, $cBrush($cWhite), 25, 15)
$g.FillRectangle($cBrush([System.Drawing.Color]::FromArgb(58,42,0)), 420, 12, 220, 28)
$g.DrawRectangle(New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255,209,102), 1), 420, 12, 220, 28)
$g.DrawString('PROTOTYPE v0.2 · 非上线页面', $f10b, $cBrush([System.Drawing.Color]::FromArgb(255,209,102)), 445, 18)
$g.DrawString('更新 2026-12-13', $f9, $cBrush([System.Drawing.Color]::FromArgb(154,167,189)), 1050, 18)

# ═══ HERO ═══
$g.FillRectangle($cBrush($cWhite), 0, 52, $w, 130)
$g.DrawString('市场代运营，agent 做重活，人守关键门', $f26, $cBrush($cInk), 25, 65)
$g.DrawString('渠道模块 × 职能模块的可插拔服务矩阵。agent 产出物料，账号操作人工执行。', $f13, $cBrush($cMuted), 25, 105)
$g.DrawString('每条数据带来源与核验日期，UNVERIFIED 显式标注——不做模板克隆。', $f13, $cBrush($cMuted), 25, 125)

# chips
$chips = @('12 个已可运行 skill','PI DUA 双引擎 L1/L2','半自动 边界','数据纪律 UNVERIFIED','桌面版 双击即用')
$cx = 25
foreach ($ch in $chips) {
  $cw = $ch.Length * 9 + 24
  $g.FillRectangle($cBrush($cWhite), $cx, 145, $cw, 28)
  $g.DrawRectangle($penLine, $cx, 145, $cw, 28)
  $g.DrawString($ch, $f11, $cBrush($cInk), $cx+10, 151)
  $cx += $cw + 10
}

# ═══ CHANNELS ═══
$g.DrawString('渠道模块（首发 5 个）', $f16, $cBrush($cInk), 25, 190)

# Row 1: HD, Walmart, Target
Draw-Card 25 225 370 155 'Home Depot Marketplace' '有底' $cGreen $cOkBg @(
  '✅ 3P，中国公司可入驻；2026 在华招商',
  '✅ 北美认证 UL/ETL + 指定仓配',
  '✅ 审核周期 8–12 周',
  '❌ 费率：各源冲突，UNVERIFIED'
) '另有 1P 门户 · agent 包待建'

Draw-Card 415 225 370 155 'Walmart Marketplace' '有底' $cGreen $cOkBg @(
  '✅ 无月租无入驻费；官方中文招商',
  '✅ 佣金：工具 15% / 电动 12% / 服装分层',
  '✅ 内地/香港企业执照（非个体户）',
  '⚠️ WFS 费率与入仓规则待核'
) ''

# Walmart red line box
$g.FillRectangle($cBrush($cRedBg), 430, 360, 340, 20)
$g.DrawString('⚠ 官方无第三方代招商——必须客户本人提交', $f9, $cBrush($cRed), 435, 363)

Draw-Card 805 225 370 155 'Target' '部分底·已回填' $cWarn $cPartBg @(
  '✅ 邀请制（官方口径）+ apply 入口 12-13',
  '✅ 财报点名增长驱动（Q3 +19.3%）',
  '✅ 大促 6/23–26；BFCM 11-27/30',
  '❌ 费率/审核周期：无公开清单'
) '📦 target-ops v0.3 ✅（8 模块结构完备）'

# Row 2: Wayfair, Macy's, PI DUA
Draw-Card 25 395 370 130 'Wayfair' '有底' $cGreen $cOkBg @(
  '✅ Dropship：无佣金无月租，报批发价',
  '✅ CastleGate 平台仓配；大件定位',
  '⚠️ 大促日历与入仓费率待核'
) '批发价制定价——平台定零售价 · agent 包待建'

Draw-Card 415 395 370 130 "Macy's" 'stub' $cMuted $cStubBg @(
  '⬜ 全字段未回填；调研任务清单已就绪',
  '⚠️ 竞品锚点 $75–250（未经官方核实）'
) '解封搜索通道后即可回填'

# PI DUA card (special blue)
$g.FillRectangle($cBrush($cBlueBg), 805, 395, 370, 130)
$g.DrawRectangle(New-Object System.Drawing.Pen($cBlue, 2), 805, 395, 370, 130)
$g.DrawString('🖥️ PI DUA 桌面版', $f14, $cBrush([System.Drawing.Color]::FromArgb(13,71,161)), 825, 410)
$g.FillRectangle($cBrush($cBlueBg), 1105, 410, 50, 18)
$g.DrawString('alpha', $f9, $cBrush($cBlue), 1112, 413)
$g.DrawString('✅ 内核 pi-kernel v2.1.0（已发布）', $f12n, $cBrush($cInk), 825, 438)
$g.DrawString('✅ 双引擎 L1 只读 / L2 落盘（禁 bash）', $f12n, $cBrush($cInk), 825, 458)
$g.DrawString('✅ 原生面板 + GUI 壳 + Swarm + durable cron', $f12n, $cBrush($cInk), 825, 478)
$g.DrawString('冒烟待登记（需模型通道）', $f11b, $cBrush($cWarn), 825, 500)

# ═══ PI DUA ENGINES ═══
$g.DrawString('PI DUA 桌面版（双引擎 · 已装配）', $f16, $cBrush($cInk), 25, 540)

# L1 card
$g.FillRectangle($cBrush($cWhite), 25, 570, 280, 100)
$g.DrawRectangle(New-Object System.Drawing.Pen($cBlue, 2), 25, 570, 280, 100)
$g.FillEllipse($cBrush($cBlue), 40, 585, 28, 28)
$g.DrawString('L1', $f12b, $cBrush($cWhite), 47, 590)
$g.DrawString('标准引擎 · 只读', $f13, $cBrush($cInk), 78, 588)
$g.DrawString('渠道情报 / 台账问答 / 准入自查', $f11, $cBrush($cMuted), 40, 615)
$g.DrawString('-t read · 禁写禁 bash · no-session', $f10, $cBrush($cMuted), 40, 635)

# L2 card
$g.FillRectangle($cBrush($cWhite), 320, 570, 280, 100)
$g.DrawRectangle(New-Object System.Drawing.Pen($cGreen, 2), 320, 570, 280, 100)
$g.FillEllipse($cBrush($cGreen), 335, 585, 28, 28)
$g.DrawString('L2', $f12b, $cBrush($cWhite), 342, 590)
$g.DrawString('高性能引擎 · 落盘', $f13, $cBrush($cInk), 373, 588)
$g.DrawString('预研包 / 上市包 / 运营包写工作区', $f11, $cBrush($cMuted), 335, 615)
$g.DrawString('-t read,edit,write · 禁 bash · session', $f10, $cBrush($cMuted), 335, 635)

# Red line card
$g.FillRectangle($cBrush($cWhite), 615, 570, 280, 100)
$g.DrawRectangle(New-Object System.Drawing.Pen($cRed, 2), 615, 570, 280, 100)
$g.DrawString('🛡️ 红线（双引擎共用）', $f13, $cBrush($cRed), 630, 588)
$g.DrawString('均禁 bash · 写边界限工作区物料', $f11, $cBrush($cMuted), 630, 615)
$g.DrawString('后台操作 → 人工执行清单', $f11, $cBrush($cMuted), 630, 635)

# durable card
$g.FillRectangle($cBrush($cWhite), 905, 570, 270, 100)
$g.DrawRectangle(New-Object System.Drawing.Pen($cWarn, 2), 905, 570, 270, 100)
$g.DrawString('durable 持久层', $f13, $cBrush($cInk), 920, 588)
$g.DrawString('pi-durable@1.10.0 · SQLite', $f11, $cBrush($cMuted), 920, 615)
$g.DrawString('崩溃恢复 · 任务图 · 自续 cron', $f11, $cBrush($cMuted), 920, 635)
$g.DrawString('⚠️ Experimental · keyless 自检 ✅', $f10, $cBrush($cWarn), 920, 655)

# ═══ STATUS BAR ═══
$g.FillRectangle($cBrush($cPartBg), 25, 685, 1150, 30)
$g.DrawString('🔑 冒烟状态：DSH 12 skill 实测 ✅ · PI 装配完成，/skill: 冒烟待登记（alpha）——模型通道配好后一键验证。', $f12n, $cBrush($cWarn), 35, 692)

# ═══ FUNCTION TABLE ═══
$g.DrawString('职能模块（11 项服务 · 3 阶段）', $f16, $cBrush($cInk), 25, 730)

$tableY = 765
$g.FillRectangle($cBrush([System.Drawing.Color]::FromArgb(240,243,248)), 25, $tableY, 1150, 25)
$g.DrawString('阶段', $f10b, $cBrush($cMuted), 45, $tableY+5)
$g.DrawString('服务', $f10b, $cBrush($cMuted), 180, $tableY+5)
$g.DrawString('agent 产出物', $f10b, $cBrush($cMuted), 420, $tableY+5)
$g.DrawString('执行角色', $f10b, $cBrush($cMuted), 850, $tableY+5)

$tableRows = @(
  @('入驻期','渠道策略','渠道对比表、优先级建议','市场调研员 · 选品分析师'),
  @('','账户管理','入驻材料清单、主体资格自查表','运营总监'),
  @('上架期','Product listing','标题/五点/属性表','Listing 工程师'),
  @('','优化与本地化','关键词表、A+ 大纲','Listing 工程师 (SOON)'),
  @('','IT 集成','对接选型表','⚠ 无角色 · 结构性缺口'),
  @('运营期','店铺管理','后台操作 SOP（人工执行）','上架专员 · 运营总监'),
  @('','物流与退货','履约方案、退货政策草稿','打单专员'),
  @('','客服','话术库、售后 SOP','客服专员'),
  @('','报表分析','周报模板 + 看板字段','数据分析师 (SOON)'),
  @('','定价分析','竞品价格监控表','竞品监控哨兵'),
  @('','广告投放','广告结构建议、预算表','广告优化师')
)
$ty = $tableY + 28
foreach ($row in $tableRows) {
  $g.DrawString($row[0], $f10, $cBrush($cBlue), 45, $ty)
  $g.DrawString($row[1], $f10, $cBrush($cInk), 180, $ty)
  $g.DrawString($row[2], $f10, $cBrush($cMuted), 420, $ty)
  $gapColor = if ($row[3] -match '缺口') { $cRed } else { $cMuted }
  $g.DrawString($row[3], $f10, $cBrush($gapColor), 850, $ty)
  $g.DrawLine($penLine, 25, $ty+18, 1175, $ty+18)
  $ty += 20
}

# ═══ PRICING ═══
$g.DrawString('定价（原型骨架，未定价）', $f16, $cBrush($cInk), 25, $ty+25)
$py = $ty + 55
$prices = @(@('Starter','1–20 SKU · 单渠道'), @('Standard','21–100 SKU · ≤2 渠道'), @('Premium','100+ SKU · 渠道不限'))
$px = 25
foreach ($p in $prices) {
  $g.FillRectangle($cBrush($cWhite), $px, $py, 370, 90)
  $g.DrawRectangle($penLine, $px, $py, 370, 90)
  $g.DrawString($p[0], $f12, $cBrush($cMuted), $px+140, $py+10)
  $g.DrawString('¥ __', $f24, $cBrush($cInk), $px+140, $py+30)
  $g.DrawString($p[1], $f9, $cBrush($cMuted), $px+140, $py+68)
  $px += 390
}
$g.DrawString('内部参考：竞品锚点 $75/$150/$250 —— 见 research/retailtantra-benchmark', $f9, $cBrush($cMuted), 25, $py+100)

# ═══ FOOTER ═══
$g.FillRectangle($cBrush($cDark), 0, $h-45, $w, 45)
$g.DrawString('口径声明：能力口径以台账为唯一事实源（12 个已可运行 skill）。内核：pi-kernel v2.1.0 · DSH 实测 ✅ · PI 冒烟待登记（alpha）', $f9, $cBrush([System.Drawing.Color]::FromArgb(154,167,189)), 15, $h-32)
$g.FillRectangle($cBrush($cDark), $w-100, $h-40, 85, 22)
$g.DrawString('PROTOTYPE', $f10b, $cBrush([System.Drawing.Color]::FromArgb(255,209,102)), $w-92, $h-36)

# save
$out = 'C:\Users\HD\adventure-retail\docs\panel-ui.png'
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Output "saved: $out ($([math]::Round((Get-Item $out).Length/1KB,1)) KB)"
