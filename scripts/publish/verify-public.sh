#!/usr/bin/env bash
# Starts the public packaged site locally and checks it end to end: no unlock screen, no cookie gate,
# every page and the main API routes answer 200, and the app's own gateway key check still protects /v1.
# Run scripts/publish/build.sh and scripts/publish/stage.py first.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

STAGE="$PWD/.zcode-site/stage"
PORT="${TEST_PORT:-13001}"
DATA="$PWD/.zcode-site/tmp-data"
BASE="http://127.0.0.1:$PORT"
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

(cd "$STAGE" && exec env PORT="$PORT" DATA_DIR="$DATA" bash start.sh > "$DATA/server.log" 2>&1) &
PID=$!
for _ in $(seq 1 60); do
  if curl -s -o /dev/null "$BASE/" 2>/dev/null; then break; fi
  sleep 0.5
done
curl -s -o /dev/null "$BASE/" 2>/dev/null || { echo "server did not start"; cat "$DATA/server.log"; exit 1; }

req() { curl -s -o "$DATA/body" -D "$DATA/headers" -w "%{http_code}" "$@"; }
check() {
  if [ "$2" = "$3" ]; then echo "ok    $1 ($3)"; else echo "FAIL  $1 (expected $2, got $3)"; FAILED=1; fi
}

check "home page answers 200 directly" 200 "$(req "$BASE/")"
grep -q "This site is private" "$DATA/body" && { echo "FAIL  unlock screen shown although the site should be public"; FAILED=1; } || echo "ok    no unlock screen"
grep -qi "set-cookie: lmv_access" "$DATA/headers" && { echo "FAIL  access cookie set on a public site"; FAILED=1; } || echo "ok    no access cookie"

for p in playground studio providers skills routing gateway mcp settings about; do
  check "page /$p is open" 200 "$(req "$BASE/$p")"
done
for a in overview about health logs skills providers settings combos keys media mcp chats; do
  check "api /api/$a is open" 200 "$(req "$BASE/api/$a")"
done

ASSET="$(grep -o '/_next/static/[^"]*\.js' "$DATA/body" | head -1)"
[ -n "$ASSET" ] && check "app asset loads without a cookie" 200 "$(req "$BASE$ASSET")" || { echo "FAIL  no app asset found in the page"; FAILED=1; }
echo "health: $(curl -s "$BASE/api/health")"

# The app's own gateway stays key-protected: visitors without a Lumivane key get the app's 401, not the gate's.
BODY="$(curl -s -H "Authorization: Bearer not-a-real-key" "$BASE/v1/models")"
case "$BODY" in
  *"Invalid or missing API key"*) echo "ok    gateway client reaches the app's own key check" ;;
  *) echo "FAIL  gateway client: $BODY"; FAILED=1 ;;
esac

grep -qi "LUMIVANE_ACCESS_CODE" "$STAGE/start.sh" && { echo "FAIL  start.sh still sets an access code"; FAILED=1; } || echo "ok    start.sh sets no access code"

if [ "$FAILED" = 0 ]; then echo "ALL CHECKS PASSED"; else echo "SOME CHECKS FAILED"; exit 1; fi
