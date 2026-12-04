@echo off
setlocal
cd /d "%~dp0"
title Multiverse RP - Prepare Portable Runtime
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Setup Runtime.ps1"
exit /b %errorlevel%
