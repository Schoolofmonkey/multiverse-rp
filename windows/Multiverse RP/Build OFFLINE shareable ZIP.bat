@echo off
setlocal
cd /d "%~dp0"
title Multiverse RP - Build clean offline release
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Build OFFLINE shareable ZIP.ps1"
if errorlevel 1 (pause & exit /b 1)
echo.
pause
