// Adventure Retail agent - Live Panel Server (no Electron, pure Node HTTP)
// Real-time status + interactive L1/L2 execution via browser
// Usage: node panel-server.mjs  -> open http://localhost:8900

import { createServer } from "http";
import { execSync, exec } from "child_process";
import { readFileSync, existsSync, readdirSync } from "fs";
import { join } from "path";

const REPO = "C:\\Users\\HD\\adventure-retail";
const PI_CLI = "C:\\Users\\HD\\.pi\\agent\\bin\\pi.ps1";
const PORT = 8900;
let KERNEL = "?";
try { KERNEL = readFileSync(join(REPO, "VERSION"), "utf8").trim(); } catch {}

function getStatus() {
  const d = {};
  try { d.kernel = readFileSync(join(REPO, "VERSION"), "utf8").trim(); } catch { d.kernel = "?"; }
  try { d.pi = readFileSync("D:\\AppMigrated\\pi\\agent\\install\\current-version", "utf8").trim(); } catch { d.pi = "?"; }
  try { execSync("powershell -c \"Get-NetTCPConnection -LocalPort 3425 -State Listen -EA Stop\"", { timeout: 3000 }); d.model = "ok"; } catch { d.model = "down"; }
  try {
    const ledger = readFileSync("C:\\Users\\HD\\.dsh\\skills\\adventure-retail\\capability-ledger.md", "utf8");
    const m = [...ledger.matchAll(/(\d+)\s*个已可运行/g)];
    d.skills = m.length ? m[m.length - 1][1] : "?";
  } catch { d.skills = "?"; }
  d.mounted = [];
  try {
    const dir = join(REPO, ".pi", "skills");
    d.mounted = readdirSync(dir, { withFileTypes: true }).filter(f => f.isDirectory()).map(f => f.name);
  } catch {}
  try { d.git = execSync(`git -C "${REPO}" log --oneline -1`, { encoding: "utf8" }).trim(); } catch { d.git = ""; }
  return d;
}

const HTML = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
*{margin:0;padding:0;box-sizing:border-box;font-family:'Segoe UI','Microsoft YaHei',sans-serif}
body{background:#0a0b10;color:#f2f3f7;padding:20px;max-width:1100px;margin:0 auto}
h1{font-size:22px;margin-bottom:4px}.sub{color:#7fb0ff;font-size:12px;margin-bottom:16px}
h2{font-size:16px;color:#e0e4ee;margin:24px 0 10px;border-bottom:1px solid #2a2e3e;padding-bottom:6px}
.chips{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 16px}
.chip{background:#1a2a3a;border:1px solid #2a4a6a;border-radius:14px;padding:4px 14px;font-size:12px}
.chip b{color:#7fb0ff}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;margin:12px 0}
.card{background:#12141e;border:1px solid #2a2e3e;border-radius:10px;padding:14px;position:relative}
.card h3{font-size:13px;color:#e0e4ee;margin-bottom:6px;display:flex;align-items:center;gap:8px}
.badge{font-size:10px;font-weight:700;border-radius:10px;padding:2px 10px;margin-left:auto}
.b-ok{background:#e6f4ec;color:#0e8a4d}.b-part{background:#fdf3e0;color:#b7791f}.b-stub{background:#eef0f4;color:#98a1b0}
.b-alpha{background:#e3f2fd;color:#1565c0}
.card .item{padding:3px 0;font-size:12px;color:#b0b8c8;display:flex;gap:6px;align-items:baseline}
.card .mk{flex-shrink:0;font-weight:700}
.mk-ok{color:#0e8a4d}.mk-warn{color:#b7791f}.mk-bad{color:#c0392b}.mk-off{color:#98a1b0}
.card .foot{margin-top:8px;font-size:10px;color:#6b7484}
.redline{margin-top:8px;background:#fdeaea;border-radius:6px;padding:6px 10px;font-size:11px;color:#c0392b}
.grid4{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;margin:12px 0}
.ecard{background:#12141e;border:1px solid #2a2e3e;border-radius:10px;padding:14px}
.ecard h4{font-size:13px;color:#e0e4ee;margin-bottom:6px;display:flex;align-items:center;gap:6px}
.ecard .dot{width:22px;height:22px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#fff;flex-shrink:0}
.ecard p{font-size:11px;color:#8a92a6;margin:4px 0}
.ecard .tech{font-size:10px;color:#6b7484;margin-top:4px}
.row{display:flex;justify-content:space-between;padding:5px 0;font-size:13px;border-bottom:1px solid #1a1e2e}
.k{color:#8a92a6}.v{color:#e0e4ee}
.ok{color:#52c41a}.err{color:#ff4d4f}.warn{color:#faad14}
table{width:100%;border-collapse:collapse;background:#12141e;border:1px solid #2a2e3e;border-radius:10px;overflow:hidden;font-size:12px;margin:12px 0}
th{background:#1a1e2e;color:#8a92a6;padding:8px 12px;text-align:left;font-size:11px}
td{padding:8px 12px;border-bottom:1px solid #1a1e2e;color:#b0b8c8}
.gap{color:#c0392b;font-weight:600}
.btns{display:flex;gap:10px;margin:16px 0}
.btn{flex:1;padding:14px;border:none;border-radius:10px;cursor:pointer;font-size:14px;font-weight:700;color:#fff}
.b1{background:#1565c0}.b2{background:#2e7d32}.b3{background:#e65100}
.btn:hover{opacity:.85}
.out{background:#12141e;border:1px solid #2a2e3e;border-radius:10px;padding:16px;min-height:150px;max-height:400px;overflow-y:auto;font-family:Consolas,monospace;font-size:12px;white-space:pre-wrap;color:#b0b8c8}
.inp{width:100%;padding:12px;border:1px solid #2a2e3e;border-radius:8px;background:#0a0b10;color:#e0e4ee;font-size:14px;margin-top:10px;resize:vertical}
.prices{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin:12px 0}
.price{background:#12141e;border:1px solid #2a2e3e;border-radius:10px;padding:18px;text-align:center}
.price h4{color:#8a92a6;font-size:12px}.price .amt{font-size:28px;font-weight:800;margin:6px 0}.price .sku{font-size:11px;color:#6b7484}
.spin{display:inline-block;width:14px;height:14px;border:2px solid #f3f3f3;border-top:2px solid #1565c0;border-radius:50%;animation:spin 1s linear infinite}
@keyframes spin{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}
.human{background:#fff8e8;border:1px solid #f0d9a0;border-radius:10px;padding:14px;font-size:12px;color:#b7791f;margin:12px 0}
</style></head><body>
<h1>🎯 Adventure Retail Agent</h1><div class="sub">PI DUA Kernel v${KERNEL} · Live Panel · <span id="live-indicator">🟢 connected</span></div>
<div class="chips">
  <div class="chip"><b>12 个</b> 已可运行 skill</div>
  <div class="chip"><b>PI DUA</b> 双引擎 L1/L2</div>
  <div class="chip"><b>半自动</b> 产出 vs 执行分离</div>
  <div class="chip"><b>数据纪律</b> 来源+核验+UNVERIFIED</div>
  <div class="chip"><b>桌面版</b> 双击即用</div>
</div>

<h2>📊 System Status</h2>
<div class="grid">
  <div class="card"><h3>Runtime</h3><div id="status">loading...</div></div>
  <div class="card"><h3>Mounted Skills</h3><div id="skills">loading...</div></div>
</div>

<h2>🚀 Execute</h2>
<div class="btns">
  <button class="btn b1" onclick="run('L1')">▶ L1 Read-Only</button>
  <button class="btn b2" onclick="run('L2')">▶ L2 Write</button>
  <button class="btn b3" onclick="run('L1','Load target-ops skill. Show role definition table.')">🔥 Smoke Test</button>
</div>
<div class="out" id="out">Ready. Click a button or type a task below.</div>
<textarea class="inp" id="inp" placeholder="Custom task... e.g. Load target-ops skill and show the 8-module compliance table" rows="3"></textarea>

<h2>📡 Channel Modules（首发 5 个）</h2>
<div class="grid">
  <div class="card"><h3>Home Depot Marketplace <span class="badge b-ok">有底</span></h3>
    <div class="item"><span class="mk mk-ok">✅</span> 3P，中国公司可入驻；2026 在华招商</div>
    <div class="item"><span class="mk mk-ok">✅</span> 北美认证 UL/ETL + 指定仓配</div>
    <div class="item"><span class="mk mk-ok">✅</span> 审核周期 8–12 周</div>
    <div class="item"><span class="mk mk-bad">❌</span> 费率：各源冲突，UNVERIFIED</div>
    <div class="foot">另有 1P 门户 · agent 包待建</div></div>
  <div class="card"><h3>Walmart Marketplace <span class="badge b-ok">有底</span></h3>
    <div class="item"><span class="mk mk-ok">✅</span> 无月租无入驻费；官方中文招商</div>
    <div class="item"><span class="mk mk-ok">✅</span> 佣金：工具 15% / 电动 12%</div>
    <div class="item"><span class="mk mk-ok">✅</span> 内地/香港企业执照</div>
    <div class="item"><span class="mk mk-warn">⚠️</span> WFS 费率与入仓规则待核</div>
    <div class="redline">⚠ 官方声明无第三方代招商</div>
    <div class="foot" style="color:#0f62fe;font-weight:600">📦 walmart-ops v0.1 ✅</div></div>
  <div class="card"><h3>Target <span class="badge b-part">部分底·已回填</span></h3>
    <div class="item"><span class="mk mk-ok">✅</span> 邀请制（官方口径）+ apply 入口</div>
    <div class="item"><span class="mk mk-ok">✅</span> 财报点名增长驱动（Q3 +19.3%）</div>
    <div class="item"><span class="mk mk-ok">✅</span> 大促 6/23–26；BFCM 11-27/30</div>
    <div class="item"><span class="mk mk-bad">❌</span> 费率/审核周期：无公开清单</div>
    <div class="foot" style="color:#0f62fe;font-weight:600">📦 target-ops v0.3 ✅（8 模块结构完备）</div></div>
  <div class="card"><h3>Wayfair <span class="badge b-ok">有底</span></h3>
    <div class="item"><span class="mk mk-ok">✅</span> Dropship：无佣金无月租，报批发价</div>
    <div class="item"><span class="mk mk-ok">✅</span> CastleGate 平台仓配；大件定位</div>
    <div class="item"><span class="mk mk-warn">⚠️</span> 大促日历与入仓费率待核</div>
    <div class="foot">批发价制定价——平台定零售价 · agent 包待建</div></div>
  <div class="card"><h3>Macy's <span class="badge b-stub">stub</span></h3>
    <div class="item"><span class="mk mk-off">⬜</span> 全字段未回填；调研任务清单已就绪</div>
    <div class="item"><span class="mk mk-warn">⚠️</span> 竞品锚点 $75–250（未经官方核实）</div>
    <div class="foot">解封搜索通道后即可回填</div></div>
</div>

<h2>🖥️ PI DUA 桌面版（双引擎 · 已装配）</h2>
<div class="grid4">
  <div class="ecard"><h4><span class="dot" style="background:#42a5f5">L1</span> 标准引擎 · 只读</h4>
    <p>渠道情报 / 台账问答 / 准入自查</p><div class="tech">-t read · 禁写禁 bash · no-session</div></div>
  <div class="ecard"><h4><span class="dot" style="background:#66bb6a">L2</span> 高性能引擎 · 落盘</h4>
    <p>预研包 / 上市包 / 运营包写工作区</p><div class="tech">-t read,edit,write · 禁 bash · session</div></div>
  <div class="ecard"><h4><span class="dot" style="background:#ff9800">▶</span> 桌面入口</h4>
    <p>双击 .cmd → 菜单 → 引擎选择</p><div class="tech">ar-agent.ps1 · ar-panel.ps1 · ar-chat.ps1</div></div>
  <div class="ecard"><h4><span class="dot" style="background:#ef5350">≡</span> durable 持久层</h4>
    <p>SQLite · 崩溃恢复 · 任务图 · 自续 cron</p><div class="tech">⚠️ Experimental · keyless 自检 ✅</div></div>
</div>
<div class="human"><b>🔑 冒烟状态：</b>DSH 路线 12 skill 实测 ✅ · PI 路线装配完成，<b>/skill: 冒烟待登记（alpha）</b>——模型通道（/login 或 magpie）配好后一键验证。</div>

<h2>📋 职能模块（11 项服务 · 3 阶段）</h2>
<table>
<tr><th style="width:80px">阶段</th><th>服务</th><th>agent 产出物</th><th style="width:180px">执行角色</th></tr>
<tr><td rowspan="2">入驻期</td><td>渠道策略</td><td>渠道对比表、优先级建议</td><td>市场调研员 · 选品分析师</td></tr>
<tr><td>账户管理</td><td>入驻材料清单、自查表</td><td>运营总监</td></tr>
<tr><td rowspan="3">上架期</td><td>Product listing</td><td>标题/五点/属性表</td><td>Listing 工程师</td></tr>
<tr><td>优化与本地化</td><td>关键词表、A+ 大纲</td><td>Listing 工程师 <span style="color:#6b7484">(SOON)</span></td></tr>
<tr><td>IT 集成</td><td>对接选型表</td><td class="gap">无角色 · 结构性缺口</td></tr>
<tr><td rowspan="6">运营期</td><td>店铺管理</td><td>后台操作 SOP（人工执行）</td><td>上架专员 · 运营总监</td></tr>
<tr><td>物流与退货</td><td>履约方案、退货政策草稿</td><td>打单专员</td></tr>
<tr><td>客服</td><td>话术库、售后 SOP</td><td>客服专员</td></tr>
<tr><td>报表分析</td><td>周报模板 + 看板字段</td><td>数据分析师 <span style="color:#6b7484">(SOON)</span></td></tr>
<tr><td>定价分析</td><td>竞品价格监控表</td><td>竞品监控哨兵</td></tr>
<tr><td>广告投放</td><td>广告结构建议、预算表</td><td>广告优化师</td></tr>
</table>

<h2>💰 定价（原型骨架，未定价）</h2>
<div class="prices">
  <div class="price"><h4>Starter</h4><div class="amt">¥ __</div><div class="sku">1–20 SKU · 单渠道</div></div>
  <div class="price"><h4>Standard</h4><div class="amt">¥ __</div><div class="sku">21–100 SKU · ≤2 渠道</div></div>
  <div class="price"><h4>Premium</h4><div class="amt">¥ __</div><div class="sku">100+ SKU · 渠道不限</div></div>
</div>

<div style="margin-top:20px;padding:12px;background:#12141e;border-radius:8px;font-size:11px;color:#6b7484">
口径声明：能力口径以台账为唯一事实源（12 个已可运行 skill）。内核：pi-kernel v2.1.0 · DSH 实测 ✅ · PI 冒烟待登记（alpha）。
</div>

<script>
async function refresh(){
  try{
    const s=await fetch('/api/status').then(r=>r.json());
    document.getElementById('live-indicator').textContent='🟢 connected';
    document.getElementById('status').innerHTML=
      '<div class="row"><span class="k">PI runtime</span><span class="v">pi '+s.pi+'</span></div>'+
      '<div class="row"><span class="k">Model channel</span><span class="v '+(s.model==='ok'?'ok':'err')+'">'+(s.model==='ok'?'magpie :3425 ✅':'magpie :3425 ❌ down')+'</span></div>'+
      '<div class="row"><span class="k">Runnable skills</span><span class="v ok">'+s.skills+'</span></div>'+
      '<div class="row"><span class="k">git</span><span class="v" style="font-size:10px">'+s.git+'</span></div>';
    document.getElementById('skills').innerHTML=s.mounted.length?s.mounted.map(m=>
      '<div class="row"><span class="v ok" style="text-align:left">✅ '+m+'</span></div>').join('')
      :'<div class="row"><span class="v" style="text-align:left">(none mounted)</span></div>';
  }catch(e){document.getElementById('live-indicator').textContent='🔴 disconnected'}
}
async function run(engine,customTask){
  const task=customTask||document.getElementById('inp').value.trim()||'Show system status.';
  const out=document.getElementById('out');
  out.innerHTML='<span class="spin"></span> Running '+engine+'...';
  try{
    const r=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({engine,task})});
    const d=await r.json();out.textContent=d.result||d.error||'(empty)';
  }catch(e){out.textContent='ERROR: '+e.message}
  refresh();
}
refresh();setInterval(refresh,10000);
</script></body></html>`;

const server = createServer((req, res) => {
  if (req.url === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getStatus()));
  } else if (req.url === '/api/run' && req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { engine, task } = JSON.parse(body);
        const tools = engine === 'L1' ? 'read' : 'read,edit,write';
        const extra = engine === 'L1' ? '--no-session --thinking low' : `--session-dir "${join(REPO, '.pi', 'sessions')}" --thinking high`;
        const cmd = `powershell -NoProfile -Command "& '${PI_CLI}' -a -t ${tools} ${extra} -p '${task.replace(/'/g, "''")}'"`;
        const r = execSync(cmd, { encoding: 'utf8', timeout: 60000, cwd: REPO });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ result: r }));
      } catch (e) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message?.substring(0, 500) || 'execution failed' }));
      }
    });
  } else if (req.url === '/kernel') {
    // pure kernel panel (no business) - same file the kernel package ships
    const f = join(REPO, 'desktop', 'kernel-panel.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(existsSync(f) ? readFileSync(f) : 'kernel-panel.html not found');
  } else if (req.url === '/panel') {
    const f = join(REPO, 'desktop', 'panel-ui.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(existsSync(f) ? readFileSync(f) : 'panel-ui.html not found');
  } else if (req.url === '/supplier') {
    const f = join(REPO, 'desktop', 'supplier-app.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(existsSync(f) ? readFileSync(f) : 'supplier-app.html not found');
  } else if (req.url === '/classic') {
    // legacy single-page panel (inline HTML above)
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML);
  } else if (req.url === '/proto') {
    // serve prototype/index.html with live status injection
    const protoPath = join(REPO, 'prototype', 'index.html');
    let html = '';
    try { html = readFileSync(protoPath, 'utf8'); } catch { html = '<html><body>prototype/index.html not found</body></html>'; }
    const liveScript = `
<script>
(function(){
  async function updateLive(){
    try{
      const s=await fetch('/api/status').then(r=>r.json());
      const el=document.getElementById('live-skills');
      if(el) el.textContent=s.skills+' 个已可运行 skill';
      const mc=document.getElementById('live-model');
      if(mc){mc.textContent=s.model==='ok'?'magpie :3425 ✅':'magpie :3425 ❌ 未启动';mc.style.color=s.model==='ok'?'#0e8a4d':'#c0392b'}
      const git=document.getElementById('live-git');
      if(git) git.textContent=s.git;
    }catch(e){}
  }
  updateLive();setInterval(updateLive,10000);
})();
</script>`;
    html = html.replace('</body>', liveScript + '\n</body>');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  } else {
    // default: the unified multi-tab desktop UI (chat.html)
    const f = join(REPO, 'desktop', 'chat.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(existsSync(f) ? readFileSync(f) : 'chat.html not found');
  }
});

server.listen(PORT, () => {
  console.log(`Panel server running at http://localhost:${PORT}`);
  console.log('  /          unified desktop UI (chat.html, live status)');
  console.log('  /panel     classic panel-ui.html');
  console.log('  /supplier  supplier-app.html');
  console.log('  /classic   legacy inline panel');
  console.log('  /proto     prototype with live injection');
  console.log('  /api/status  JSON (kernel/pi/model/skills/mounted/git)');
});
