# Always-on server (guide 10-A): build if needed, run on 127.0.0.1:3000, restart 5s after a crash.
# Skips if a server already answers. Rotates the log when it passes 2MB.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $root
$logDir = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'server.log'
$state = Join-Path $logDir 'state.txt'

function Test-Healthy {
  try { return (Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 'http://127.0.0.1:3000/api/health').StatusCode -eq 200 }
  catch { return $false }
}

if (Test-Healthy) { Write-Output 'Server already running.'; exit 0 }
Set-Content -Path $state -Value 'running'

$marker = Join-Path $root 'node_modules\.install-ok'
$lock = Join-Path $root 'package-lock.json'
if (-not (Test-Path $marker) -or (Get-FileHash $marker).Hash -ne (Get-FileHash $lock).Hash) {
  Add-Content $log "=== $(Get-Date -Format s) install"
  cmd /c "npm ci --no-audit --no-fund >> `"$log`" 2>&1"
  if ($LASTEXITCODE -eq 0) { Copy-Item $lock $marker -Force } else { exit 1 }
}
node scripts\ensure-secrets.mjs | Out-Null
if ($true) {
  Add-Content $log "=== $(Get-Date -Format s) build"
  cmd /c "npm run build >> `"$log`" 2>&1"
}

while ((Get-Content $state -ErrorAction SilentlyContinue) -eq 'running') {
  if ((Test-Path $log) -and ((Get-Item $log).Length -gt 2MB)) { Move-Item $log "$log.1" -Force }
  Add-Content $log "=== $(Get-Date -Format s) start"
  cmd /c "npm start >> `"$log`" 2>&1"
  if ((Get-Content $state -ErrorAction SilentlyContinue) -ne 'running') { break }
  Add-Content $log "=== $(Get-Date -Format s) server exited, restarting in 5s"
  Start-Sleep -Seconds 5
}
