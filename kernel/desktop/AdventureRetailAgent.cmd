@echo off
title Adventure Retail Agent (PI DUA)
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ar-agent.ps1"
pause
