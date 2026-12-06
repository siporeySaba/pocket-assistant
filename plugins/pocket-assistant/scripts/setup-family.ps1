# Creates the family's private space in the shared database and saves its key on this computer.
# Usage: powershell -ExecutionPolicy Bypass -File setup-family.ps1 -Name "Family name" [-ApiKey ... -Project ...]
param([Parameter(Mandatory)][string]$Name, [string]$ApiKey = "", [string]$Project = "", [string]$ListUrl = "")
$dir = Join-Path $env:USERPROFILE ".claude\pocket-assistant"
$envFile = Join-Path $dir "family.env"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$cfg = @{}
if (Test-Path $envFile) { foreach ($l in [IO.File]::ReadAllLines($envFile)) { if ($l -match '^(\w+)=(.*)$') { $cfg[$Matches[1]] = $Matches[2].Trim() } } }
if ($ApiKey) { $cfg.FIREBASE_API_KEY = $ApiKey }
if ($Project) { $cfg.FIREBASE_PROJECT = $Project }
if ($ListUrl) { $cfg.LIST_URL = $ListUrl }
if (-not $cfg.FIREBASE_API_KEY -or -not $cfg.FIREBASE_PROJECT) { Write-Host "Missing -ApiKey / -Project"; exit 1 }
if ($cfg.FAMILY_KEY) { Write-Host "A family already exists on this computer (key kept)." }
else {
  $bytes = New-Object byte[] 30; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $cfg.FAMILY_KEY = ([Convert]::ToBase64String($bytes) -replace '\+', '-' -replace '/', '_' -replace '=', '')
}
$url = "https://firestore.googleapis.com/v1/projects/$($cfg.FIREBASE_PROJECT)/databases/(default)/documents/f/$($cfg.FAMILY_KEY)?key=$($cfg.FIREBASE_API_KEY)&updateMask.fieldPaths=name&updateMask.fieldPaths=created"
$body = @{ fields = @{ name = @{ stringValue = $Name }; created = @{ integerValue = [string][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() } } } | ConvertTo-Json -Depth 5 -Compress
try {
  Invoke-RestMethod -Method Patch -Uri $url -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($body)) | Out-Null
} catch { Write-Host "Could not create the family: $($_.Exception.Message)"; exit 1 }
$lines = $cfg.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }
[IO.File]::WriteAllText($envFile, (($lines -join "`n") + "`n"))
icacls $envFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
Write-Host "Family '$Name' is ready. The bot can now manage the shared shopping list."
