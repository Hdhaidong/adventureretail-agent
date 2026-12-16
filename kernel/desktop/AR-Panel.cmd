@echo off
title Adventure Retail Agent - Native Panel
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ar-panel.ps1"
