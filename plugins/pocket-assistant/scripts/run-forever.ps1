# מריץ את הבוט ומפעיל אותו מחדש אם נסגר או קרס. Ctrl+C פעמיים בחלון כדי לעצור לגמרי.
param([string]$WorkDir = $env:USERPROFILE)
$host.UI.RawUI.WindowTitle = "Pocket Assistant - Telegram bot"
# בלי "מצב בחירה": לחיצה בחלון המסוף מקפיאה אותו (QuickEdit) והבוט נתקע. מכבים אותו לחלון הזה.
try {
  Add-Type -Namespace PA -Name Con -MemberDefinition '[DllImport("kernel32.dll")] public static extern System.IntPtr GetStdHandle(int h); [DllImport("kernel32.dll")] public static extern bool GetConsoleMode(System.IntPtr h, out uint m); [DllImport("kernel32.dll")] public static extern bool SetConsoleMode(System.IntPtr h, uint m);'
  $h = [PA.Con]::GetStdHandle(-10); $m = 0
  if ([PA.Con]::GetConsoleMode($h, [ref]$m)) { [PA.Con]::SetConsoleMode($h, (($m -band -bnot 0x40) -bor 0x80)) | Out-Null }
} catch {}
$start = Join-Path $PSScriptRoot "start-bot.ps1"
while ($true) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File $start $WorkDir
  Write-Host "Bot stopped. Restarting in 15 seconds (Ctrl+C to quit)..."
  Start-Sleep -Seconds 15
}
