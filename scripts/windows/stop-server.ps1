# Stop the server on purpose and leave a "stopped" mark so the watchdog does not restart it.
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$logDir = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logDir | Out-Null
Set-Content -Path (Join-Path $logDir 'state.txt') -Value 'stopped'
# Find node by its command line (works on Korean Windows too - guide 8.3)
$procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*next*start*' -and $_.CommandLine -like "*$root*" }
if (-not $procs) { $procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*next*start*-p 3000*' } }
foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
Write-Output "Stopped ($(@($procs).Count) process)."
