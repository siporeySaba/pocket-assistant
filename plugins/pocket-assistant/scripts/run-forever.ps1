# מריץ את הבוט ומפעיל אותו מחדש אם נסגר או קרס. Ctrl+C פעמיים בחלון כדי לעצור לגמרי.
param([string]$WorkDir = $env:USERPROFILE)
$host.UI.RawUI.WindowTitle = "Pocket Assistant - Telegram bot"
$start = Join-Path $PSScriptRoot "start-bot.ps1"
while ($true) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File $start $WorkDir
  Write-Host "Bot stopped. Restarting in 15 seconds (Ctrl+C to quit)..."
  Start-Sleep -Seconds 15
}
