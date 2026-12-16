# commit-desktop.ps1 — 桌面仓一键:技能包生成 + 提交 + 推送
# 用法:powershell -ExecutionPolicy Bypass -File commit-desktop.ps1
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot

Write-Host '=== 1. 生成技能知识包 ===' -ForegroundColor Cyan
powershell -ExecutionPolicy Bypass -File build-skills.ps1

Write-Host '=== 2. git add -A ===' -ForegroundColor Cyan
git add -A 2>&1 | Out-Host

Write-Host '=== 3. commit ===' -ForegroundColor Cyan
git commit -m "feat: 分发渠道 —— 技能知识包接入会话(knowledge_list/search/read) + 打包进安装器 + ollama/BYO 模型" 2>&1 | Out-Host

Write-Host '=== 4. push ===' -ForegroundColor Cyan
$env:GIT_SSH_COMMAND = 'C:/Windows/System32/OpenSSH/ssh.exe'
$env:GIT_TERMINAL_PROMPT = '0'
git push 2>&1 | Out-Host

Write-Host '=== 结果 ===' -ForegroundColor Cyan
git log --oneline -2 | Out-Host
git status -sb | Select-Object -First 1 | Out-Host
if ((git status --short | Measure-Object).Count -eq 0) { Write-Host '✅ 桌面仓入库完成' -ForegroundColor Green } else { Write-Host '⚠️ 仍有未提交文件' -ForegroundColor Yellow }
