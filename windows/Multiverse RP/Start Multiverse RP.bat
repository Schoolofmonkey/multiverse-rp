@echo off
setlocal
cd /d "%~dp0"
title Multiverse RP - Portable

if not exist "runtime\python.exe" (
    echo.
    echo Multiverse RP needs its portable Python runtime once.
    echo This downloads the official Windows embeddable Python package,
    echo not a system-wide Python installation.
    echo.
    call "%~dp0Setup Runtime.bat"
    if errorlevel 1 (
        echo.
        echo Runtime setup did not finish. See README-FIRST.txt.
        pause
        exit /b 1
    )
)

if not exist "app\index.html" (
    echo Missing app\index.html. Unzip the complete portable package first.
    pause
    exit /b 1
)

echo Starting Multiverse RP on http://127.0.0.1:5003/
echo Your stories and media are in this folder's Data directory.
echo Leave this window open; close it when you are done.
echo.
"%~dp0runtime\python.exe" -I "%~dp0server\portable_server.py"
if errorlevel 1 (
    echo.
    echo Multiverse RP could not start. See any error above.
    pause
)
endlocal
