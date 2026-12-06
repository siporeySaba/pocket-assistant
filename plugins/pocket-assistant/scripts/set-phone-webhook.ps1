# שומר את כתובת ה-Webhook של הטלפון (MacroDroid) בלי להעביר אותה בצ'אט.
$dir = Join-Path $env:USERPROFILE ".claude\pocket-assistant"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$secure = Read-Host "Paste the MacroDroid webhook URL (hidden)" -AsSecureString
$url = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)).Trim()
if ($url -notmatch '^https://\S+$') { Write-Host "That does not look like an https URL. Nothing was saved."; exit 1 }
$file = Join-Path $dir "phone.env"
[IO.File]::WriteAllText($file, "PHONE_WEBHOOK_URL=$url`n")
icacls $file /inheritance:r /grant:r "$($env:USERNAME):F" | Out-Null
Write-Host "Saved to $file. Sending a test (flash message) to the phone..."
try { Invoke-WebRequest -UseBasicParsing -Uri ($url + $(if ($url.Contains('?')) {'&'} else {'?'}) + "action=test&p1=&p2=&p3=") -TimeoutSec 15 | Out-Null; Write-Host "Sent. You should see a message on the phone." } catch { Write-Host "Test failed: $($_.Exception.Message)" }
