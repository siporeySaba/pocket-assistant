# שמירת טוקן בוט הטלגרם בלי להציג אותו ובלי לעבור דרך הצ'אט.
# הרצה: powershell -ExecutionPolicy Bypass -File set-telegram-token.ps1
$dir = Join-Path $env:USERPROFILE ".claude\channels\telegram"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$secure = Read-Host "Paste the bot token from BotFather (hidden)" -AsSecureString
$token = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ($token -notmatch '^\d+:[A-Za-z0-9_-]{30,}$') { Write-Host "The token format looks wrong. Nothing was saved."; exit 1 }
$envFile = Join-Path $dir ".env"
$lines = @()
if (Test-Path $envFile) { $lines = Get-Content $envFile | Where-Object { $_ -notmatch '^TELEGRAM_BOT_TOKEN=' } }
$lines += "TELEGRAM_BOT_TOKEN=$token"
# חשוב: סוף שורה LF בלבד – שרת הטלגרם לא מזהה שורות עם CRLF
[IO.File]::WriteAllText($envFile, (($lines -join "`n") + "`n"))
# הרשאות: רק המשתמש הנוכחי
icacls $envFile /inheritance:r /grant:r "$($env:USERNAME):F" | Out-Null
Write-Host "Saved to $envFile (only your user can read it)."
