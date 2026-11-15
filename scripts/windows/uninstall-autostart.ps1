# Remove the two scheduled tasks registered by install-autostart.ps1 (the app and its data are untouched).
Unregister-ScheduledTask -TaskName 'MyWorkspace-Server' -Confirm:$false -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName 'MyWorkspace-Watchdog' -Confirm:$false -ErrorAction SilentlyContinue
Write-Output 'Removed auto-start tasks.'
