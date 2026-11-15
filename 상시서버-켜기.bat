@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\windows\install-autostart.ps1
echo.
echo Starting the server in the background now...
wscript scripts\windows\start-hidden.vbs
pause
