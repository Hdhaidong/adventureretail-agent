// Adventure Retail agent - KERNEL Panel Server (pure agent, NO business)
// Serves the business-free kernel panel with live runtime status.
// Usage: node kernel-server.mjs  -> http://localhost:8901
// Paths derive from this script's location, so the same file works in the
// dev repo (desktop/ -> repo root) and in an extracted kernel package
// (desktop/ -> package root with .pi/skills + VERSION).

import { createServer } from "http";
import { execSync } from "child_process";
import { readFileSync, readdirSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dir = dirname(fileURLToPath(import.meta.url));
const REPO = process.env.AR_REPO || dirname(__dir);
const PORT = 8901;
const PANEL_FILE = join(__dir, "kernel-panel.html");

const KERNEL = (() => { try { return readFileSync(join(REPO, "VERSION"), "utf8").trim(); } catch { return "?"; } })();
const PI_CLI = process.env.PI_CLI
  || (existsSync(join(REPO, ".pi", "agent", "bin", "pi.ps1")) ? join(REPO, ".pi", "agent", "bin", "pi.ps1")
  : join(process.env.USERPROFILE || "C:\\Users\\HD", ".pi", "agent", "bin", "pi.ps1"));

function getStatus() {
  const d = { kernel: KERNEL };
  try { d.pi = readFileSync("D:\\AppMigrated\\pi\\agent\\install\\current-version", "utf8").trim(); } catch { d.pi = "?"; }
  d.model = "down";
  try { execSync('powershell -c "Get-NetTCPConnection -LocalPort 3425 -State Listen -EA Stop"', { timeout: 3000 }); d.model = "ok"; } catch {}
  d.mounted = [];
  try { d.mounted = readdirSync(join(REPO, ".pi", "skills"), { withFileTypes: true }).filter(f => f.isDirectory()).map(f => f.name); } catch {}
  try { d.git = execSync(`git -C "${REPO}" log --oneline -1`, { encoding: "utf8" }).trim(); } catch { d.git = ""; }
  d.durable = existsSync(join(REPO, "routes", "pi", "durable-host", "node_modules", "@earendil-works", "pi-durable"));
  return d;
}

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
        res.end(JSON.stringify({ error: e.message?.substring(0, 500) || 'failed' }));
      }
    });
  } else {
    let html = '<html><body>kernel-panel.html not found next to kernel-server.mjs</body></html>';
    try { html = readFileSync(PANEL_FILE, 'utf8'); } catch {}
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  }
});

server.listen(PORT, () => {
  console.log(`Kernel panel (no business) at http://localhost:${PORT}  [kernel v${KERNEL}]`);
  console.log(`  repo/package root: ${REPO}`);
  console.log('  /api/status  JSON (kernel/pi/model/mounted/durable/git)');
  console.log('  /api/run     POST {engine,task} -> PI CLI (L1 read / L2 read,edit,write)');
});
