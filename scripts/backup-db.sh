#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Daily PostgreSQL backup for EduCRM (CRM + Telegram bot share one database).
#
# Default: dumps the `postgres` container of docker-compose.yml.
# External DB: set DATABASE_URL (needs pg_dump installed on the host).
#
#   ./scripts/backup-db.sh                       # manual run
#   crontab -e  →  30 2 * * * /opt/edu-crm/scripts/backup-db.sh >> /opt/edu-crm/backups/backup.log 2>&1
#
# Restore (careful — replaces data):
#   docker compose exec -T postgres pg_restore -U postgres -d edu_crm --clean --if-exists < backups/edu_crm_XXXX.dump
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# Pick up BACKUP_* settings from .env without exporting secrets to children.
if [[ -f .env ]]; then
  BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-$(grep -E '^BACKUP_KEEP_DAYS=' .env | cut -d= -f2- || true)}"
  BACKUP_DIR="${BACKUP_DIR:-$(grep -E '^BACKUP_DIR=' .env | cut -d= -f2- || true)}"
fi
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date +%Y-%m-%d_%H-%M)"
FILE="$BACKUP_DIR/edu_crm_${STAMP}.dump"
TMP="${FILE}.part"
trap 'rm -f "$TMP"' EXIT

echo "[$(date -Is)] backup started → $FILE"
if [[ -n "${DATABASE_URL:-}" ]]; then
  pg_dump --format=custom --no-owner "$DATABASE_URL" > "$TMP"
else
  docker compose exec -T postgres pg_dump -U postgres -d edu_crm --format=custom --no-owner > "$TMP"
fi

# A custom-format dump starts with the "PGDMP" magic; anything else is an error page.
if [[ ! -s "$TMP" ]] || [[ "$(head -c 5 "$TMP")" != "PGDMP" ]]; then
  echo "[$(date -Is)] ERROR: dump is empty or invalid — keeping previous backups" >&2
  exit 1
fi

mv "$TMP" "$FILE"
chmod 600 "$FILE"
echo "[$(date -Is)] backup OK ($(du -h "$FILE" | cut -f1))"

# Rotation: delete dumps older than KEEP_DAYS days.
find "$BACKUP_DIR" -maxdepth 1 -name 'edu_crm_*.dump' -type f -mtime "+${KEEP_DAYS}" -print -delete \
  | sed "s/^/[$(date -Is)] removed old backup: /"
