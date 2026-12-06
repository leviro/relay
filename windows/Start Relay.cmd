@echo off
setlocal
title Leviro Relay
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0start-relay.ps1"
if errorlevel 1 (
    echo.
    echo Relay could not start. Read the message above and try again.
    pause
    exit /b 1
)
