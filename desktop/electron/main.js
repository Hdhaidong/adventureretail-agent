const { app, BrowserWindow, ipcMain } = require('electron');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

// Pure kernel - no business layer. Status comes from the runtime, not from any business ledger.
const PI_CLI = 'C:\\Users\\HD\\.pi\\agent\\bin\\pi.ps1';
let win;

function getStatus() {
  const d = {};
  // PI runtime version
  try { d.piVersion = fs.readFileSync('D:\\AppMigrated\\pi\\agent\\install\\current-version', 'utf8').trim(); }
  catch { try { d.piVersion = require(path.join(__dirname, 'node_modules', '@earendil-works', 'pi-coding-agent', 'package.json')).version; } catch { d.piVersion = 'unknown'; } }

  // Model channel (generic check, no business reference)
  d.modelChannel = 'not configured';
  d.modelOk = false;
  try {
    execSync('powershell -c "Get-NetTCPConnection -LocalPort 3425 -State Listen -ErrorAction Stop"', { timeout: 3000 });
    d.modelChannel = 'local proxy :3425';
    d.modelOk = true;
  } catch {}
  if (!d.modelOk && process.env.OPENAI_API_KEY) { d.modelChannel = 'env key (OPENAI_API_KEY)'; d.modelOk = true; }

  // Mounted skills (generic count, no business names)
  const skillsDir = path.join(__dirname, '..', '..', '.pi', 'skills');
  try {
    const mounted = fs.readdirSync(skillsDir, { withFileTypes: true }).filter(f => f.isDirectory()).map(f => f.name);
    d.mountedSkills = mounted.length ? mounted.join(', ') : '(none mounted)';
    d.skillCount = mounted.length;
  } catch { d.mountedSkills = '(no skills dir)'; d.skillCount = 0; }

  // Kernel version from single source (repo VERSION file)
  try { d.kernel = fs.readFileSync(path.join(__dirname, '..', '..', 'VERSION'), 'utf8').trim(); }
  catch { d.kernel = 'unknown'; }

  // Runtime status
  d.runtime = 'PI DUA kernel';
  d.engine = 'L1 (read) / L2 (read,edit,write) - bash disabled';
  return d;
}

function createWindow() {
  win = new BrowserWindow({
    width: 900, height: 620,
    title: 'Adventure Retail Agent - Kernel',
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  win.loadFile('index.html');
  win.setMenuBarVisibility(false);
}

ipcMain.handle('get-status', () => getStatus());
ipcMain.handle('run-engine', (e, engine, task) => {
  return new Promise((resolve) => {
    // L1 read-only (default) / L2 material write - bash always disabled
    const tools = engine === 'L2' ? 'read,edit,write' : 'read';
    const extra = engine === 'L2'
      ? `--session-dir "${path.join(__dirname, '..', '..', '.pi', 'sessions')}" --thinking high`
      : '--no-session --thinking low';
    const cmd = `powershell -NoProfile -Command "& '${PI_CLI}' -a -t ${tools} ${extra} -p '${task.replace(/'/g, "''")}'"`;
    try {
      const r = execSync(cmd, { encoding: 'utf8', timeout: 60000, cwd: path.join(__dirname, '..', '..') });
      resolve(r);
    } catch (err) { resolve('ERROR: ' + (err.message || err).substring(0, 500)); }
  });
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
