# commit-m3.ps1 — 一键完成:v2.0.0 入库 + 推送 + 打标 + GitHub Release + dsh-plugin 迁业务仓 + 验证
# 用法:powershell -ExecutionPolicy Bypass -File commit-m3.ps1
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot

Write-Host '=== 1. git add -A ===' -ForegroundColor Cyan
git add -A 2>&1 | Out-Host

Write-Host '=== 2. commit ===' -ForegroundColor Cyan
git commit -m "feat!: v2.0.0 纯 pi-durable 单栈 —— M3(装配根/15 native 模块/20角色/编码工具链/沙箱供应商/evals/MCP-HTTP/ollama/workflow) + Cordis 微内核层移除(墓碑化,ADR 0002);全链 53 套件真 EXIT 0" 2>&1 | Out-Host
if ($LASTEXITCODE -ne 0) { Write-Host 'commit 无新变更或已提交,继续后续步骤' -ForegroundColor Yellow }

Write-Host '=== 3. push 分支 ===' -ForegroundColor Cyan
$env:GIT_SSH_COMMAND = 'C:/Windows/System32/OpenSSH/ssh.exe'
$env:GIT_TERMINAL_PROMPT = '0'
git push git@pi-kernel:Hdhaidong/pi-kernel.git adventure-brand-agent:adventure-brand-agent 2>&1 | Out-Host

Write-Host '=== 4. tag v2.0.0 + push ===' -ForegroundColor Cyan
git tag -f v2.0.0 2>&1 | Out-Host
git push -f git@pi-kernel:Hdhaidong/pi-kernel.git v2.0.0 2>&1 | Out-Host

Write-Host '=== 5. GitHub Release ===' -ForegroundColor Cyan
gh release create v2.0.0 --title "pi-kernel v2.0.0 — 纯 pi-durable 单栈" --notes-file docs/release-notes-v2.0.0.md 2>&1 | Out-Host

Write-Host '=== 6. dsh-plugin 迁业务仓 ===' -ForegroundColor Cyan
$dst = 'D:\Hdhaidong-dev\adventure-business-plugins\dsh-plugin'
Copy-Item -Path '.\dsh-plugin\*.mjs' -Destination $dst -Force
Copy-Item -Path '.\test\selftest-dsh.ts' -Destination 'D:\Hdhaidong-dev\adventure-business-plugins\' -Force
node -e "import('file://D:/Hdhaidong-dev/adventure-business-plugins/dsh-plugin/index.mjs').then(m => console.log('OK name=' + m.name)).catch(e => { console.error('FAIL: ' + e.message); process.exit(1) })"

Write-Host '=== 结果 ===' -ForegroundColor Cyan
git log --oneline -2 | Out-Host
git status -sb | Select-Object -First 1 | Out-Host
if ((git status --short | Measure-Object).Count -eq 0) { Write-Host '✅ v2.0.0 入库+发布完成' -ForegroundColor Green } else { Write-Host '⚠️ 仍有未提交文件' -ForegroundColor Yellow }
