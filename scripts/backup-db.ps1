# ─────────────────────────────────────────────────────────────────────────────
# Daily PostgreSQL backup for the CURRENT local Windows setup
# (Postgres in C:\Users\LAPTOP\tools\pgsql, DATABASE_URL from apps\api\.env).
# On the Linux server use scripts/backup-db.sh instead.
#
# Manual run:
#   powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
# Register a daily task (03:00):
#   schtasks /Create /F /SC DAILY /ST 03:00 /TN "EduCRM Backup" /TR "powershell -NoProfile -ExecutionPolicy Bypass -File \"C:\Users\LAPTOP\Documents\Inventor LLM\edu-crm\scripts\backup-db.ps1\""
# ─────────────────────────────────────────────────────────────────────────────
param(
  [string]$BackupDir = (Join-Path (Split-Path $PSScriptRoot -Parent) 'backups'),
  [int]$KeepDays = 14,
  [string]$PgDump = 'C:\Users\LAPTOP\tools\pgsql\bin\pg_dump.exe'
)
$ErrorActionPreference = 'Stop'

$root = Split-Path $PSScriptRoot -Parent
$envFile = Join-Path $root 'apps\api\.env'
$line = Get-Content $envFile | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
if (-not $line) { throw "DATABASE_URL not found in $envFile" }
$url = ($line -replace '^\s*DATABASE_URL\s*=\s*', '').Trim().Trim('"').Trim("'")
# pg_dump does not understand Prisma's ?schema=public parameter
$url = $url -replace '[?&]schema=[^&]*', ''

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$stamp = Get-Date -Format 'yyyy-MM-dd_HH-mm'
$file = Join-Path $BackupDir "edu_crm_$stamp.dump"
$log = Join-Path $BackupDir 'backup.log'

& $PgDump --format=custom --no-owner --file="$file.part" $url
if ($LASTEXITCODE -ne 0) {
  Add-Content $log "[$(Get-Date -Format s)] ERROR: pg_dump exit code $LASTEXITCODE"
  Remove-Item "$file.part" -ErrorAction SilentlyContinue
  exit 1
}
Move-Item "$file.part" $file -Force
$sizeKb = [math]::Round((Get-Item $file).Length / 1KB)
Add-Content $log "[$(Get-Date -Format s)] backup OK: $file ($sizeKb KB)"

Get-ChildItem $BackupDir -Filter 'edu_crm_*.dump' |
  Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
  ForEach-Object {
    Remove-Item $_.FullName
    Add-Content $log "[$(Get-Date -Format s)] removed old backup: $($_.Name)"
  }
Write-Output "Backup OK: $file ($sizeKb KB)"
