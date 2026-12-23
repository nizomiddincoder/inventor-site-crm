#!/bin/sh
# Single-service mode: API + web + Telegram bot manager in one container (Dockerfile target "app").
#   web listens on $PORT (set by Railway), API on 127.0.0.1:$API_PORT, bots on 127.0.0.1:$BOT_PORT.
# If the API or web exits, the container exits so Railway restarts it.
# The bot manager is restarted on its own: a bot problem never takes the site down.
set -e

WEB_PORT="${PORT:-3000}"
API_PORT="${API_PORT:-4000}"
BOT_PORT="${BOT_PORT:-4100}"
# PORT=4000 left in Railway variables (from the two-service setup) used to put
# web and API on the same port -> EADDRINUSE crash. Keep the internal ports apart.
if [ "$API_PORT" = "$WEB_PORT" ]; then
  API_PORT=$((WEB_PORT + 1))
fi
if [ "$BOT_PORT" = "$WEB_PORT" ] || [ "$BOT_PORT" = "$API_PORT" ]; then
  BOT_PORT=$((API_PORT + 100))
fi

# The centre this deployment serves: the public site at / and the CRM behind "Kirish".
export SITE_ORG_SLUG="${SITE_ORG_SLUG:-inventor}"
# First admin (SEED_ADMIN_EMAIL/PASSWORD) goes into the same centre.
export SEED_ORG_SLUG="${SEED_ORG_SLUG:-$SITE_ORG_SLUG}"

cd /app/apps/api
echo "[start-all] prisma migrate deploy"
npx prisma migrate deploy

# Empty database (first start): create the centre with its courses, mentors and site texts.
# Does nothing once the centre exists, so edits made in the CRM are never overwritten.
echo "[start-all] site setup (first start only)"
npx tsx prisma/seed-site.ts --create-org --if-missing || echo "[start-all] site setup failed - continuing"

# Public site starting content (courses, programs, mentors, contacts). Safe on real data: it only
# fills empty fields and never deletes. Turn SITE_SEED=true on for one deploy, then off again.
if [ "${SITE_SEED:-false}" = "true" ]; then
  echo "[start-all] site seed (SITE_SEED=true)"
  npx tsx prisma/seed-site.ts || echo "[start-all] site seed failed - continuing"
fi

echo "[start-all] API on :$API_PORT"
# WEB_INTERNAL_URL: where the API tells the web app to refresh cached site pages after a CRM edit
PORT="$API_PORT" BOT_URL="http://127.0.0.1:$BOT_PORT" WEB_INTERNAL_URL="${WEB_INTERNAL_URL:-http://127.0.0.1:$WEB_PORT}" node dist/src/server.js &
API_PID=$!

cd /app
echo "[start-all] web on :$WEB_PORT"
PORT="$WEB_PORT" HOSTNAME=0.0.0.0 API_URL="http://127.0.0.1:$API_PORT" BOT_URL="http://127.0.0.1:$BOT_PORT" \
  node apps/web/server.js &
WEB_PID=$!

if [ "${BOT_ENABLED:-true}" = "true" ]; then
  echo "[start-all] bot manager on :$BOT_PORT"
  (
    cd /app/apps/bot
    while true; do
      PORT= BOT_PORT="$BOT_PORT" node dist/src/index.js
      echo "[start-all] bot manager exited ($?) - restarting in 10s"
      sleep 10
    done
  ) &
  BOT_PID=$!
else
  BOT_PID=""
fi

shutdown() {
  kill -TERM "$API_PID" "$WEB_PID" $BOT_PID 2>/dev/null || true
  wait "$API_PID" "$WEB_PID" 2>/dev/null || true
  exit 0
}
trap shutdown TERM INT

set +e
while kill -0 "$API_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do
  sleep 2
done
echo "[start-all] a process exited - stopping container"
kill -TERM "$API_PID" "$WEB_PID" $BOT_PID 2>/dev/null
wait
exit 1
