# מפעיל את Claude Code עם ערוץ הטלגרם. מוודא ש-Claude ו-Bun נמצאים ב-PATH גם בחלון שנפתח לפני ההתקנה.
$extra = @("$env:USERPROFILE\.local\bin", "$env:USERPROFILE\.bun\bin")
foreach ($p in $extra) { if ((Test-Path $p) -and ($env:Path -notlike "*$p*")) { $env:Path = "$p;$env:Path" } }
if (-not (Get-Command bun -ErrorAction SilentlyContinue)) { Write-Host "Bun is not installed. Run: powershell -c `"irm bun.sh/install.ps1 | iex`""; exit 1 }
if (-not (Get-Command claude -ErrorAction SilentlyContinue)) { Write-Host "Claude Code is not installed. Run: irm https://claude.ai/install.ps1 | iex"; exit 1 }
# אם החלון נפתח מתוך אפליקציית Claude, הוא יורש משתני סביבה של "סשן-ילד" שמונעים עליית שרת הטלגרם. מנקים אותם.
Get-ChildItem env: | Where-Object { $_.Name -match '^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_AGENT_SDK|CLAUDE_PID|CLAUDE_PREVIEW|MCP_)' } | ForEach-Object { Remove-Item "env:$($_.Name)" }
$dir = if ($args.Count -gt 0) { $args[0] } else { Join-Path $env:USERPROFILE "pocket-assistant-home" }
New-Item -ItemType Directory -Force -Path $dir | Out-Null
# קובץ ההוראות הקבועות (כללי בטיחות) – מועתק פעם אחת, המשתמש יכול לערוך אותו
$rules = Join-Path $dir "CLAUDE.md"
if (-not (Test-Path $rules)) { Copy-Item (Join-Path (Split-Path $PSScriptRoot) "templates\CLAUDE.md") $rules }
# הרשאות מצומצמות לפעולות בטוחות (טלגרם, טלפון, חיפוש, תיקיית notes) – כדי שלא יקפצו כפתורי אישור על כל שאלה
New-Item -ItemType Directory -Force -Path (Join-Path $dir ".claude"), (Join-Path $dir "notes") | Out-Null
$perm = Join-Path $dir ".claude\settings.json"
if (-not (Test-Path $perm)) { Copy-Item (Join-Path (Split-Path $PSScriptRoot) "templates\settings.json") $perm }
Set-Location $dir
# מודל: ברירת מחדל sonnet לחיסכון במכסה. לשינוי: משתנה סביבה POCKET_MODEL (opus / sonnet / haiku)
$model = if ($env:POCKET_MODEL) { $env:POCKET_MODEL } else { "sonnet" }
claude --model $model --no-chrome --channels plugin:telegram@claude-plugins-official
