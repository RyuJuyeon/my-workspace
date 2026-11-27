@echo off
chcp 65001 > nul
cd /d "%~dp0"
REM Upload this workspace to your GitHub repository (public).
REM Secrets (.env.local) and your data folders are excluded by .gitignore.
set "REPO=RyuJuyeon/my-workspace"

if exist "%ProgramFiles%\Git\cmd\git.exe" set "PATH=%ProgramFiles%\Git\cmd;%PATH%"
if exist "%LOCALAPPDATA%\Programs\Git\cmd\git.exe" set "PATH=%LOCALAPPDATA%\Programs\Git\cmd;%PATH%"
git --version > nul 2>&1
if errorlevel 1 goto nogit
if not exist .git goto norepo

REM 2) Record any new changes first
git add -A
git diff --cached --name-only | findstr /i /c:".env.local" /c:"data/store.json" /c:"data-dev/" > nul
if not errorlevel 1 goto leak
git diff --cached --quiet
if errorlevel 1 git commit -q -m "Update workspace"

REM 3) Connect to GitHub (once) and upload
git remote get-url origin > nul 2>&1
if errorlevel 1 git remote add origin https://github.com/%REPO%.git
git branch -M main
echo Uploading to github.com/%REPO% ...
echo (A GitHub sign-in window may open the first time - sign in and allow.)
git push -u origin main
if errorlevel 1 goto pushfail
echo.
echo [OK] Uploaded. Open: https://github.com/%REPO%
pause
goto end

:pushfail
echo [!] Upload failed. Check that the repository exists:
echo     https://github.com/%REPO%  (create it with no README)
pause
goto end

:leak
echo [!] A secret or data file was about to be saved. Stopped - nothing was recorded.
git reset -q
pause
goto end

:norepo
echo [!] No Git record yet. Run the record file once first, then try again.
pause
goto end

:nogit
echo [!] Git is not installed. Install from https://git-scm.com/download/win
pause

:end
