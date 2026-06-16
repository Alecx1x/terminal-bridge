@echo off
title Terminal Bridge + Tunnel
cd /d "%~dp0"
del "%~dp0tunnel.log" >nul 2>&1
echo ============================================================
echo  Starting Terminal Bridge server + Cloudflare tunnel...
echo  Your phone URL (changes each launch) is saved to:
echo     %~dp0tunnel.log   and shown in the cloudflared window below.
echo  Password is shown in the "Terminal Bridge server" window.
echo ============================================================
echo.
start "Terminal Bridge server" cmd /k node server.js
timeout /t 3 >nul
"%~dp0cloudflared.exe" tunnel --url http://localhost:7820 --logfile "%~dp0tunnel.log"
pause
