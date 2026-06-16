@echo off
title Terminal Bridge
cd /d "%~dp0"
echo Starting Terminal Bridge...
echo Phone (same Wi-Fi):  http://192.168.18.4:7820
echo.
node server.js
pause
