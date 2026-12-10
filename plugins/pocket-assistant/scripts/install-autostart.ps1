# מגדיר הפעלה אוטומטית של הבוט בכל כניסה ל-Windows, ומונע שינה כשהמחשב מחובר לחשמל.
# הרצה: powershell -ExecutionPolicy Bypass -File install-autostart.ps1 [-WorkDir C:\path] [-NoSleepChange] [-Remove]
param([string]$WorkDir = (Join-Path $env:USERPROFILE "pocket-assistant-home"), [switch]$NoSleepChange, [switch]$Remove)
$taskName = "PocketAssistant-TelegramBot"
$nightly = "PocketAssistant-NightlyRefresh"
if ($Remove) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $nightly -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Autostart removed."; exit 0
}
New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
# סימון התיקייה כמהימנה, כדי שהבוט לא ייתקע על שאלת "Do you trust this folder?" כשהוא עולה לבד
$cfg = Join-Path $env:USERPROFILE ".claude.json"
if (Test-Path $cfg) {
  $key = ($WorkDir -replace '\\','/')
  $js = "const fs=require('fs');const f=process.argv[1];const k=process.argv[2];const j=JSON.parse(fs.readFileSync(f,'utf8'));j.projects=j.projects||{};j.projects[k]=Object.assign({allowedTools:[]},j.projects[k],{hasTrustDialogAccepted:true});fs.writeFileSync(f,JSON.stringify(j,null,2));"
  if (Get-Command node -ErrorAction SilentlyContinue) { node -e $js $cfg $key } else { Write-Host "Node not found: open 'claude' once in $WorkDir and accept the trust question." }
}
$runner = Join-Path $PSScriptRoot "run-forever.ps1"
$arg = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File `"$runner`" `"$WorkDir`""
# conhost (חלון קונסולה פשוט) ולא Windows Terminal: ב-Terminal חלון הבוט המוקטן תפס ליבת מעבד שלמה כל הזמן
$action = New-ScheduledTaskAction -Execute "conhost.exe" -Argument "powershell.exe $arg"
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$trigger.Delay = "PT30S"   # לתת לרשת לעלות
$settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Description "Claude Code Telegram bot (pocket-assistant)" -Force | Out-Null
Write-Host "Autostart registered: $taskName (at logon, minimized window)."
# ריענון לילי 04:00: סוגר את הסשן (run-forever מעלה חדש) – מאפס את ההקשר שמצטבר ומקטין צריכת מכסה
$kill = "Get-CimInstance Win32_Process | Where-Object { `$_.Name -eq 'claude.exe' -and `$_.CommandLine -match '--channels' } | ForEach-Object { Stop-Process -Id `$_.ProcessId -Force }"
$a2 = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -Command `"$kill`""
$t2 = New-ScheduledTaskTrigger -Daily -At 4am
Register-ScheduledTask -TaskName $nightly -Action $a2 -Trigger $t2 -Settings (New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -StartWhenAvailable) -Description "Fresh bot session nightly (pocket-assistant)" -Force | Out-Null
Write-Host "Nightly refresh registered: $nightly (04:00)."
if (-not $NoSleepChange) {
  powercfg /change standby-timeout-ac 0
  powercfg /change hibernate-timeout-ac 0
  Write-Host "Sleep disabled while plugged in (battery settings unchanged)."
}
