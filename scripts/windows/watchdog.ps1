# Runs every 5 minutes (Task Scheduler). If the server does not answer, clean up and start it again.
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$state = Join-Path $root 'logs\state.txt'
if ((Get-Content $state -ErrorAction SilentlyContinue) -eq 'stopped') { exit 0 }
try { $ok = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 'http://127.0.0.1:3000/api/health').StatusCode -eq 200 } catch { $ok = $false }
if ($ok) { exit 0 }
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*next*start*' -and $_.CommandLine -like "*$root*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$(Join-Path $PSScriptRoot 'start-hidden.vbs')`"" -WindowStyle Hidden
