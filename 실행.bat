@echo off
chcp 65001 > nul
cd /d "%~dp0"
set "LOG=%~dp0run-log.txt"
echo ==== %date% %time% ==== > "%LOG%"

where node >> "%LOG%" 2>&1
if errorlevel 1 goto nonode
node -v >> "%LOG%" 2>&1
call npm -v >> "%LOG%" 2>&1

curl -s http://127.0.0.1:3000/api/health > nul 2>&1
if not errorlevel 1 goto already

REM install-ok is a copy of package-lock.json written only after a complete install.
REM If the install was interrupted or the package list changed, install again cleanly.
if not exist node_modules\.install-ok goto install
fc /b package-lock.json node_modules\.install-ok > nul 2>&1
if not errorlevel 1 goto build
:install
echo [1/3] Installing packages cleanly. Takes 2-5 minutes. Do NOT close this window...
call npm ci --no-audit --no-fund >> "%LOG%" 2>&1
if errorlevel 1 goto fail
copy /y package-lock.json node_modules\.install-ok > nul

:build
REM create ENCRYPTION_KEY and CRON_SECRET in .env.local if missing (values are never printed)
node scripts\ensure-secrets.mjs
echo [2/3] Building...
call npm run build >> "%LOG%" 2>&1
if errorlevel 1 goto fail

echo [3/3] Starting server. The browser opens automatically when ready.
echo       Keep this window open. Close it to stop the server.
start "" /b node scripts\open-when-ready.mjs
call npm start
goto end

:already
echo Server is already running. Opening the browser.
start "" http://localhost:3000/today
goto end

:nonode
echo [!] Node.js was not found. Install the LTS version from https://nodejs.org, restart the PC, then run this again.
pause
goto end

:fail
echo.
echo [!] Something failed. Last lines of run-log.txt:
echo ------------------------------------------------
powershell -NoProfile -Command "Get-Content -Path %LOG% -Tail 25"
echo ------------------------------------------------
pause

:end
