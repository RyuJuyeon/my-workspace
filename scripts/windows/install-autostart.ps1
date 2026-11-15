# Register two tasks for the current user: start at logon, and a 5-minute watchdog.
$here = $PSScriptRoot
$vbs = Join-Path $here 'start-hidden.vbs'
$wd = Join-Path $here 'watchdog.ps1'
$a1 = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`""
$t1 = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
Register-ScheduledTask -TaskName 'MyWorkspace-Server' -Action $a1 -Trigger $t1 -Description 'Personal AI workspace server' -Force | Out-Null
$a2 = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$wd`""
$t2 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName 'MyWorkspace-Watchdog' -Action $a2 -Trigger $t2 -Description 'Restart workspace server if it stops answering' -Force | Out-Null
Write-Output 'Registered: MyWorkspace-Server (at logon), MyWorkspace-Watchdog (every 5 min).'
Write-Output 'Tip: turn off sleep in Windows power settings so the PC stays on.'
