// Adventure Retail agent - KERNEL Panel Server (pure agent, NO business)
// Serves a business-free kernel panel with live runtime status.
// Usage: node kernel-server.mjs  -> http://localhost:8901

import { createServer } from "http";
import { execSync } from "child_process";
import { readFileSync, readdirSync, existsSync } from "fs";
import { join } from "path";

const PORT = 8901;
const skillsDir = "C:\\Users\\HD\\adventure-retail\\.pi\\skills";

function getStatus() {
  const d = {};
  try { d.pi = readFileSync("D:\\AppMigrated\\pi\\agent\\install\\current-version", "utf8").trim(); } catch { d.pi = "?"; }
  d.model = "down";
  try { execSync('powershell -c "Get-NetTCPConnection -LocalPort 3425 -State Listen -EA Stop"', { timeout: 3000 }); d.model = "ok"; } catch {}
  d.mounted = [];
  try { d.mounted = readdirSync(skillsDir, { withFileTypes: true }).filter(f => f.isDirectory()).map(f => f.name); } catch {}
  try { d.git = execSync(`git -C "C:\\Users\\HD\\adventure-retail" log --oneline -1`, { encoding: "utf8" }).trim(); } catch { d.git = ""; }
  d.durable = existsSync("C:\\Users\\HD\\adventure-retail\\routes\\pi\\durable-host\\node_modules\\@earendil-works\\pi-durable");
  return d;
}

const HTML = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
*{margin:0;padding:0;box-sizing:border-box;font-family:'Segoe UI','Microsoft YaHei',sans-serif}
body{background:#0d1117;color:#c9d1d9;padding:24px;max-width:800px;margin:0 auto}
h1{font-size:20px;color:#58a6ff;margin-bottom:2px}
.sub{color:#8b949e;font-size:12px;margin-bottom:20px}
h2{font-size:14px;color:#58a6ff;margin:20px 0 8px;border-bottom:1px solid #21262d;padding-bottom:6px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:10px 0}
.card{background:#161b22;border:1px solid #30363d;border-radius:8px;padding:14px}
.card h3{font-size:12px;color:#58a6ff;margin-bottom:8px}
.row{display:flex;justify-content:space-between;padding:4px 0;font-size:12px}
.k{color:#8b949e}.v{color:#c9d1d9}
.ok{color:#3fb950}.err{color:#f85149}.warn{color:#d29922}
.badge{font-size:10px;padding:2px 8px;border-radius:10px;display:inline-block}
.b-ok{background:#123d20;color:#3fb950}.b-err{background:#3d1a1a;color:#f85149}
.btns{display:flex;gap:8px;margin:14px 0}
.btn{flex:1;padding:10px;border:none;border-radius:6px;cursor:pointer;font-size:12px;font-weight:600}
.b1{background:#238636;color:#fff}.b2{background:#1f6feb;color:#fff}
.btn:hover{opacity:.85}
.out{background:#0d1117;border:1px solid #30363d;border-radius:6px;padding:12px;min-height:100px;max-height:300px;overflow-y:auto;font-family:Consolas,monospace;font-size:11px;white-space:pre-wrap;color:#8b949e}
.inp{width:100%;padding:10px;border:1px solid #30363d;border-radius:6px;background:#0d1117;color:#c9d1d9;font-size:12px;margin-top:8px;resize:vertical}
.feature{display:flex;align-items:flex-start;gap:8px;padding:6px 0;font-size:12px}
.fmark{color:#3fb950;font-weight:700;flex-shrink:0}
.fdimm{color:#484f58}
.human{background:#1a1a1a;border:1px solid #d29922;border-radius:6px;padding:10px;font-size:11px;color:#d29922;margin:10px 0}
.engine-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0}
.ecard{background:#161b22;border:1px solid #30363d;border-radius:8px;padding:12px}
.ecard h4{font-size:12px;color:#58a6ff;margin-bottom:6px}
.ecard p{font-size:11px;color:#8b949e;margin:3px 0}
.ecard .tech{font-size:10px;color:#484f58;margin-top:4px}
.spin{display:inline-block;width:12px;height:12px;border:2px solid #30363d;border-top:2px solid #58a6ff;border-radius:50%;animation:spin 1s linear infinite}
@keyframes spin{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}
</style></head><body>
<h1>⚙️ Adventure Retail Agent — Kernel</h1>
<div class="sub">PI DUA pure agent runtime · no business layer · v1.1</div>

<h2>📊 Runtime Status</h2>
<div class="grid">
  <div class="card"><h3>Engine</h3><div id="status">loading...</div></div>
  <div class="card"><h3>Mounted Skills</h3><div id="skills">loading...</div></div>
</div>

<h2>⚙️ Kernel Capabilities</h2>
<div class="feature"><span class="fmark">✅</span><span><b>Dual Engine (DUAL ENGINE)</b> — L1 read-only / L2 material write, same fact source, -Engine switch</span></div>
<div class="feature"><span class="fmark">✅</span><span><b>Agent Skills Spec</b> — SKILL.md + frontmatter, .pi/skills/ recursive discovery, /skill:name loading</span></div>
<div class="feature"><span class="fmark">✅</span><span><b>Multi-tenant v1</b> — -Tenant &lt;name&gt; session/data isolation (.tenants/&lt;name&gt;/sessions)</span></div>
<div class="feature"><span class="fmark">✅</span><span><b>Electron Desktop</b> — WinForms panel + GUI chat shell + TUI menu, three entry points</span></div>
<div class="feature"><span class="fmark">✅</span><span><b>Swarm Orchestrator v1</b> — process-level parallel workers (task queue + MaxParallel)</span></div>
<div class="feature"><span class="fmark">✅</span><span><b>One-click Installer</b> — Node/PI check + auto-mount + desktop shortcuts + model channel wizard</span></div>
<div class="feature"><span class="fmark">✅</span><span><b>Release Packager</b> — git archive clean export + SHA256 auto-generation + conditional signing</span></div>
<div class="feature"><span class="fdimm">⏳</span><span><b>Sandbox/Approval</b> — containerization (Gondolin/Docker/OpenShell) — P1</span></div>
<div class="feature"><span class="fdimm">⏳</span><span><b>Signing</b> — flow ready, awaiting certificate — P3</span></div>

<h2>📋 任务执行</h2>
<div class="btns">
  <button class="btn b1" onclick="run('L1')">▶ L1 只读执行</button>
  <button class="btn b2" onclick="run('L2')">▶ L2 落盘执行</button>
</div>
<div class="out" id="out">Kernel ready. Type a task or click a button.</div>
<textarea class="inp" id="inp" placeholder="输入任务... 加载技能包 / 查询状态 / 生成物料" rows="2"></textarea>

<h2>📡 通道（Channels）</h2>
<div class="engine-grid">
  <div class="ecard"><h4>💬 Conversation Channel</h4>
    <p> durable 会话通道 — 对话/输入/输出/工具调用全部提交 SQLite</p>
    <div class="tech">pi-durable@1.10.0 · 崩溃恢复 · 检查点续跑</div></div>
  <div class="ecard"><h4>📡 Signal Channel</h4>
    <p>信号通道 — webhook 结果 / 外部事件 → 唤醒沉睡任务</p>
    <div class="tech">defineSignal + readSignal · typed JSON delivery</div></div>
  <div class="ecard"><h4>🕸️ Task Graph Channel</h4>
    <p>任务图通道 — 编排器 spawn 子任务 → allSettled join → 聚合</p>
    <div class="tech">multi-agent.mjs · keyless E2E ✅ · ownership: task</div></div>
  <div class="ecard"><h4>📄 Document Channel</h4>
    <p>文档通道 — 会话/任务级 JSON 文档读写（chord document state）</p>
    <div class="tech">tx.doc() · durable JSON documents</div></div>
</div>

<h2>🤖 自动化（Automation）</h2>
<div class="engine-grid">
  <div class="ecard"><h4>⏰ Durable Scheduler</h4>
    <p>自续触发式定时任务 — defineTask + sleepUntil</p>
    <div class="tech">scheduler.mjs · keyless 自检 ✅ · 精确触发 → 干净退出</div></div>
  <div class="ecard"><h4>🗓️ Windows Cron</h4>
    <p>Windows 计划任务通道 — register-cron.ps1 按日/周/月注册</p>
    <div class="tech">register-cron.ps1 · 输出落 repo\runs\</div></div>
  <div class="ecard"><h4>🐝 Swarm 编排</h4>
    <p>进程级并行多 agent — 任务队列文件 + MaxParallel 控制</p>
    <div class="tech">swarm.ps1 · 3-64 workers · DryRun 模式</div></div>
  <div class="ecard"><h4>🕸️ Task Graph 编排</h4>
    <p>durable 任务图 — 编排器 spawn 子任务 → allSettled join → 聚合报告</p>
    <div class="tech">multi-agent.mjs · keyless E2E ✅ · 6 API 契约</div></div>
</div>

<h2>🔬 Durable Persistence Layer</h2>
<div class="engine-grid">
  <div class="ecard"><h4>📍 Host (host.mjs)</h4>
    <p>Harness.open + SQLite storage</p>
    <p>Conversation + task graph runtime</p>
    <div class="tech">pi-durable@1.10.0 · keyless selftest OK</div></div>
  <div class="ecard"><h4>🔮 Roadmap</h4>
    <p>LLM reasoning in worker phases</p>
    <p>Task graph orchestration of platform agents</p>
    <div class="tech">Awaiting model channel (key/magpie)</div></div>
</div>

<div class="human">⚠️ Kernel has no business layer. Business capabilities are injected via mounted skill packs in .pi/skills/. The kernel does not know what Target, Walmart, or any platform is.</div>

<script>
async function refresh(){
  try{
    const s=await fetch('/api/status').then(r=>r.json());
    document.getElementById('status').innerHTML=
      '<div class="row"><span class="k">PI version</span><span class="v">pi '+s.pi+'</span></div>'+
      '<div class="row"><span class="k">Model channel</span><span class="v '+(s.model==='ok'?'ok':'err')+'">'+(s.model==='ok'?'magpie :3425 ✅':'magpie :3425 ❌')+'</span></div>'+
      '<div class="row"><span class="k">durable installed</span><span class="v '+(s.durable?'ok':'err')+'">'+(s.durable?'✅ pi-durable 1.10.0':'❌ not installed')+'</span></div>'+
      '<div class="row"><span class="k">git</span><span class="v" style="font-size:10px">'+(s.git||'')+'</span></div>';
    document.getElementById('skills').innerHTML=
      '<div class="row"><span class="k">Count</span><span class="v ok">'+s.mounted.length+'</span></div>'+
      (s.mounted.length?s.mounted.map(m=>'<div class="row"><span class="v ok" style="text-align:left">✅ '+m+'</span></div>').join(''):'<div class="row"><span class="v mut">none</span></div>');
  }catch(e){}
}
async function run(engine){
  const task=document.getElementById('inp').value.trim()||'Show kernel status.';
  const out=document.getElementById('out');out.innerHTML='<span class="spin"></span> Running...';
  try{const r=await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({engine,task})});
    const d=await r.json();out.textContent=d.result||d.error||'(empty)';}catch(e){out.textContent='ERROR: '+e.message}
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
        const extra = engine === 'L1' ? '--no-session --thinking low' : `--session-dir "${join('C:\\Users\\HD\\adventure-retail', '.pi', 'sessions')}" --thinking high`;
        const piCli = 'C:\\Users\\HD\\.pi\\agent\\bin\\pi.ps1';
        const cmd = `powershell -NoProfile -Command "& '${piCli}' -a -t ${tools} ${extra} -p '${task.replace(/'/g, "''")}'"`;
        const r = execSync(cmd, { encoding: 'utf8', timeout: 60000, cwd: 'C:\\Users\\HD\\adventure-retail' });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ result: r }));
      } catch (e) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message?.substring(0, 500) || 'failed' }));
      }
    });
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML);
  }
});

server.listen(PORT, () => {
  console.log(`Kernel panel (no business) at http://localhost:${PORT}`);
});
