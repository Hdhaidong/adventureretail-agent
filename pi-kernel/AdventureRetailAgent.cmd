@echo off
rem Adventure Retail Agent - one-click launcher (pi-kernel serve mode)
rem Starts the kernel console (panel + API). Port 8902 default (8901 reserved: user data-platform local server).
cd /d %~dp0
where node >nul 2>nul || (echo [ERROR] Node.js not found in PATH & pause & exit /b 1)
if not exist "node_modules\jiti\lib\jiti-cli.mjs" (
  echo [SETUP] first run: installing dependencies...
  call npm install --ignore-scripts --no-audit --no-fund || (echo [ERROR] npm install failed & pause & exit /b 1)
)
set AR_CLI_CONSOLE_PORT=8902
rem update check(non-blocking;feed=local dist/latest.json,可换 http 发布地址)
node scripts\update-check.mjs "file:///%~dp0..\dist\latest.json" >nul 2>nul
if %errorlevel%==1 echo [UPDATE] 发现新版本,请到发布页下载(dist\latest.json)
set AR_CLI_CONSOLE_PORT=8902
start "" http://127.0.0.1:8902
echo Adventure Retail Agent starting - panel: http://127.0.0.1:8902  (Ctrl+C to stop)
node node_modules\jiti\lib\jiti-cli.mjs cli\cli-main.ts --serve
pause


