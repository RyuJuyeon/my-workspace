@echo off
chcp 65001 > nul
cd /d "%~dp0"
REM Save a snapshot of the project with Git (a safety net to roll back).
REM Secrets (.env.local) and your data folder are excluded by .gitignore.
REM Use a fresh Git install even if PATH is not refreshed yet
if exist "%ProgramFiles%\Git\cmd\git.exe" set "PATH=%ProgramFiles%\Git\cmd;%PATH%"
if exist "%LOCALAPPDATA%\Programs\Git\cmd\git.exe" set "PATH=%LOCALAPPDATA%\Programs\Git\cmd;%PATH%"
REM Actually run git: a broken "git" shortcut on PATH must not count as installed
git --version > nul 2>&1
if errorlevel 1 goto nogit

if exist .git goto ready
git init -b main
if errorlevel 1 goto fail
:ready
git config user.name > nul 2>&1
if errorlevel 1 git config user.name "my-workspace"
git config user.email > nul 2>&1
if errorlevel 1 git config user.email "me@my-workspace.local"

git add -A
REM Safety check: stop if a secret or data file was picked up
git diff --cached --name-only | findstr /i /c:".env.local" /c:"data/store.json" /c:"data-dev/" > nul
if not errorlevel 1 goto leak

git diff --cached --quiet
if not errorlevel 1 goto nothing

git rev-parse --verify HEAD > nul 2>&1
if errorlevel 1 (
  git commit -q -m "First record: workspace steps 1-10"
) else (
  git commit -q -m "Update"
)
if errorlevel 1 goto fail
echo.
echo [OK] Saved. Recent records:
git log --oneline -5
pause
goto end

:nothing
echo Nothing changed since the last record.
git log --oneline -3
pause
goto end

:nogit
echo [!] Git is not installed.
echo     1) Install it from the page that opens now (keep the default options).
echo     2) Then double-click this file again.
start "" https://git-scm.com/download/win
pause
goto end

:leak
echo [!] A secret or data file was about to be saved. Stopped - nothing was recorded.
git reset -q
pause
goto end

:fail
echo [!] Git reported an error above.
pause

:end
