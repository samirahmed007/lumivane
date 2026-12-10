#!/usr/bin/env bash
# Runs the packaged site on 13001 with the access code for the browser check,
# with the data folder and logs under .zcode-site/tmp-browser.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
STAGE="$PWD/.zcode-site/stage"
DATA="$PWD/.zcode-site/tmp-browser"
PORT=13001
mkdir -p "$DATA"
rm -f "$DATA"/*.log
CODE="$(tr -d '\n' < "$PWD/.zcode-site/access-code")"
(cd "$STAGE" && exec env PORT="$PORT" LUMIVANE_ACCESS_CODE="$CODE" LUMIVANE_DATA="$DATA/lumivane" WORKSPACE_DIR="$DATA/workspace" node server.js > "$DATA/server.log" 2>&1) &
echo $! > "$DATA/pid"
for _ in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" 2>/dev/null && break; sleep 0.5; done
curl -s -o /dev/null "http://127.0.0.1:$PORT/" && echo "packaged site on :$PORT (pid $(cat "$DATA/pid"))" || { echo "did not start"; tail -5 "$DATA/server.log"; exit 1; }
