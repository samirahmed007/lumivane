#!/usr/bin/env bash
# Starts the packaged site locally and checks the access-code gate end to end.
# Run scripts/publish/build.sh and scripts/publish/stage.py first.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

STAGE="$PWD/.zcode-site/stage"
PORT="${TEST_PORT:-13001}"
DATA="$PWD/.zcode-site/tmp-data"
BASE="http://127.0.0.1:$PORT"
CODE="$(tr -d '\n' < .zcode-site/access-code)"
FAILED=0
PID=""

rm -rf "$DATA"
mkdir -p "$DATA"

stop() {
  [ -n "$PID" ] && kill "$PID" 2>/dev/null || true
  [ -n "$PID" ] && wait "$PID" 2>/dev/null || true
  PID=""
}
trap stop EXIT

# start.sh sets every variable itself, including the access code; `exec` keeps the PID that is stopped later.
start() {
  (cd "$STAGE" && exec env PORT="$PORT" DATA_DIR="$DATA" bash start.sh > "$DATA/server.log" 2>&1) &
  PID=$!
  for _ in $(seq 1 60); do
    if curl -s -o /dev/null "$BASE/" 2>/dev/null; then return 0; fi
    sleep 0.5
  done
  echo "server did not start"
  cat "$DATA/server.log"
  exit 1
}

# req <curl args…>: stores the body and headers, prints the HTTP status
req() { curl -s -o "$DATA/body" -D "$DATA/headers" -w "%{http_code}" "$@"; }
check() {
  if [ "$2" = "$3" ]; then echo "ok    $1 ($3)"; else echo "FAIL  $1 (expected $2, got $3)"; FAILED=1; fi
}
cookie() { grep -i '^set-cookie:' "$DATA/headers" | sed 's/^[^:]*: *//' | tr -d '\r' | cut -d';' -f1; }

start
check "locked: page visit shows the unlock screen" 200 "$(req "$BASE/")"
grep -q "This site is private" "$DATA/body" && echo "ok    unlock screen content present" || { echo "FAIL  unlock screen content missing"; FAILED=1; }
check "locked: data request is refused" 401 "$(req "$BASE/api/skills")"
check "locked: asset request is refused" 401 "$(req "$BASE/favicon.ico")"
check "locked: gateway request without credentials is refused" 401 "$(req "$BASE/v1/models")"
check "wrong code is rejected" 401 "$(req -X POST -H "x-access-code: not-the-code" "$BASE/api/access")"
check "empty code is rejected" 401 "$(req -X POST "$BASE/api/access")"
check "correct code is accepted" 200 "$(req -X POST -H "x-access-code: $CODE" "$BASE/api/access")"
COOKIE="$(cookie)"
[ -n "$COOKIE" ] && echo "ok    unlock sets a session cookie" || { echo "FAIL  no cookie set"; FAILED=1; }

check "unlocked: data request is allowed" 200 "$(req -H "Cookie: $COOKIE" "$BASE/api/skills")"
check "unlocked: app page is served" 200 "$(req -H "Cookie: $COOKIE" "$BASE/playground")"
grep -q "This site is private" "$DATA/body" && { echo "FAIL  app page still shows the unlock screen"; FAILED=1; } || echo "ok    app page instead of the unlock screen"
ASSET="$(grep -o '/_next/static/[^"]*\.js' "$DATA/body" | head -1)"
check "unlocked: app asset loads" 200 "$(req -H "Cookie: $COOKIE" "$BASE$ASSET")"
echo "health: $(curl -s -H "Cookie: $COOKIE" "$BASE/api/health")"

# A gateway client with its own key gets past the gate and is then checked by the app's gateway key check.
BODY="$(curl -s -H "Authorization: Bearer not-a-real-key" "$BASE/v1/models")"
case "$BODY" in
  *"Invalid or missing API key"*) echo "ok    gateway client reaches the app's own key check" ;;
  *) echo "FAIL  gateway client: $BODY"; FAILED=1 ;;
esac

stop
rm -rf "$DATA"
mkdir -p "$DATA"

# Without a configured code the gate must be completely off (local and desktop use).
(cd "$STAGE" && exec env PORT="$PORT" LUMIVANE_DATA="$DATA/lumivane" WORKSPACE_DIR="$DATA/workspace" node server.js > "$DATA-server-open.log" 2>&1) &
PID=$!
for _ in $(seq 1 60); do curl -s -o /dev/null "$BASE/" 2>/dev/null && break; sleep 0.5; done
check "no code configured: site is open" 200 "$(req "$BASE/api/skills")"
stop

if [ "$FAILED" = 0 ]; then echo "ALL CHECKS PASSED"; else echo "SOME CHECKS FAILED"; exit 1; fi
