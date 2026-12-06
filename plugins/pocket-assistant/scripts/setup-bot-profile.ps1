# מגדיר את פרופיל הבוט בטלגרם: שם, תיאור, מסך פתיחה ותפריט פקודות. הטוקן נקרא מהקובץ ולא מוצג.
param([string]$Name = "העוזר האישי שלי")
$envFile = Join-Path $env:USERPROFILE ".claude\channels\telegram\.env"
$line = ([IO.File]::ReadAllText($envFile) -split "`n") | Where-Object { $_ -like 'TELEGRAM_BOT_TOKEN=*' } | Select-Object -First 1
$token = $line.Substring(19).Trim()
function Invoke-Bot($method, $body) {
  $bytes = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 5 -Compress))
  $r = Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$token/$method" -ContentType "application/json; charset=utf-8" -Body $bytes
  Write-Host "$method : $($r.ok)"
}
Invoke-Bot "setMyName" @{ name = $Name }
Invoke-Bot "setMyShortDescription" @{ short_description = "עוזר אישי: יומן, תזכורות, שעון מעורר ומוזיקה בטלפון. פשוט כותבים לו." }
Invoke-Bot "setMyDescription" @{ description = "👋 שלום! אני העוזר האישי שלך.`n`nכתוב לי בשפה חופשית, למשל:`n📅 מה יש לי מחר?`n⏰ תעיר אותי ב-6:30`n⏱️ טיימר לרבע שעה`n🎵 תעצור את המוזיקה`n📱 איפה הטלפון שלי?`n📍 מסעדה טובה קרובה`n🎙️ אפשר גם לשלוח הודעה קולית או הקלטה לתמלול`n`nאני מבקש אישור לפני מחיקה או שליחה." }
$cmds = @(
  @{ command = "today";    description = "📅 מה יש לי היום ביומן" },
  @{ command = "tomorrow"; description = "📅 מה יש לי מחר" },
  @{ command = "week";     description = "🗓️ סיכום השבוע" },
  @{ command = "remind";   description = "🔔 תזכיר לי" },
  @{ command = "list";     description = "🛒 רשימת קניות" },
  @{ command = "near";     description = "📍 מסעדות ומקומות קרובים" },
  @{ command = "weather";  description = "🌤️ מזג אוויר" },
  @{ command = "shabbat";  description = "🕯️ זמני שבת" },
  @{ command = "alarm";    description = "⏰ שעון מעורר" },
  @{ command = "timer";    description = "⏱️ טיימר" },
  @{ command = "find";     description = "📱 צלצל כדי למצוא את הטלפון" },
  @{ command = "pause";    description = "⏸️ עצור מוזיקה" },
  @{ command = "help";     description = "❓ מה אני יודע לעשות" }
)
Invoke-Bot "setMyCommands" @{ commands = $cmds }
# ערוץ הטלגרם דורס בכל הפעלה את התפריט של "כל הצ'אטים הפרטיים" ב-3 פקודות באנגלית.
# תפריט ברמת צ'אט ספציפי גובר עליו – לכן מגדירים אותו לכל משתמש מאושר.
$acc0 = Join-Path $env:USERPROFILE ".claude\channels\telegram\access.json"
if (Test-Path $acc0) {
  foreach ($id in ([IO.File]::ReadAllText($acc0) | ConvertFrom-Json).allowFrom) {
    Invoke-Bot "setMyCommands" @{ commands = $cmds; scope = @{ type = "chat"; chat_id = [long]$id } }
    Invoke-Bot "setChatMenuButton" @{ chat_id = [long]$id; menu_button = @{ type = "commands" } }
  }
}
# תגובת 👀 מיידית על כל הודעה שהתקבלה
$acc = Join-Path $env:USERPROFILE ".claude\channels\telegram\access.json"
if (Test-Path $acc) {
  $j = [IO.File]::ReadAllText($acc) | ConvertFrom-Json
  if ($j.PSObject.Properties.Name -contains 'ackReaction') { $j.ackReaction = "👀" } else { $j | Add-Member ackReaction "👀" }
  [IO.File]::WriteAllText($acc, ($j | ConvertTo-Json -Depth 10))
  Write-Host "ackReaction set"
}
