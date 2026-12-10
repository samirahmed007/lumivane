#!/usr/bin/env bash
# Media Studio end to end against the dev server: blank start, a real image (keyless provider), a video
# with progress, the Extend flow and the sequence player. Video needs a provider key, so a temporary local
# stand-in for a video API (scripts/media/mock_video_server.mjs) and a temporary provider stand in;
# both are removed at the end, together with the test results.
# Usage: scripts/verify_studio.sh [http://localhost:3000]
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
BASE="${1:-http://localhost:3000}"
DIR="$PWD/scripts/media"
SHOTS="$PWD/scripts/shots"
PORT=13099
MOCK="http://127.0.0.1:$PORT"
PROVIDER=""
MOCK_PID=""
RESULT=1

cleanup() {
  if [ -n "$PROVIDER" ]; then
    # Everything the test created: the provider's results, the real image, and the provider itself.
    ids=$(cat "$DIR/cleanup.json" 2>/dev/null)
    ids="$ids $(tail -1 "$SHOTS/studio-test.log" 2>/dev/null | python3 -c 'import sys, json; print(json.load(sys.stdin).get("ids", {}).get("image", "").rsplit("/", 1)[-1])' 2>/dev/null)"
    ids="$ids $(curl -s "$BASE/api/media" 2>/dev/null | python3 -c 'import sys, json; print(" ".join(i["id"] for i in json.load(sys.stdin) if i.get("providerId") == sys.argv[1]))' "$PROVIDER" 2>/dev/null)"
    for id in $ids; do curl -s -X DELETE "$BASE/api/media/$id" >/dev/null; done
    curl -s -X DELETE "$BASE/api/providers/$PROVIDER" >/dev/null
  fi
  [ -n "$MOCK_PID" ] && kill "$MOCK_PID" 2>/dev/null
  # The background job may have forked: stop whatever still listens on the test port.
  for pid in $(ss -ltnp 2>/dev/null | awk -v p=":$PORT" '$4 ~ p {print $NF}' | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do kill "$pid" 2>/dev/null; done
  rm -f "$DIR"/frame-*.txt "$DIR/requests.jsonl" "$DIR/cleanup.json" "$DIR/mock.log"
}
trap cleanup EXIT
mkdir -p "$SHOTS"

json_field() { python3 -c "import sys, json; d = json.load(sys.stdin); print($1)"; }

echo "== test clip and temporary video API"
[ -f "$DIR/out.mp4" ] && [ -f "$DIR/seek.png" ] || python3 "$DIR/make_test_video.py"
node "$DIR/mock_video_server.mjs" > "$DIR/mock.log" 2>&1 &
MOCK_PID=$!
for _ in $(seq 1 40); do curl -s "$MOCK/__stats" >/dev/null 2>&1 && break; sleep 0.25; done
curl -s "$MOCK/__stats" >/dev/null || { echo "mock video API did not start (see scripts/media/mock.log)"; cat "$DIR/mock.log"; exit 1; }

echo "== temporary provider"
PROVIDER=$(curl -s -X POST "$BASE/api/providers" -H 'content-type: application/json' -d "{\"name\":\"Studio test video\",\"description\":\"Temporary local stand-in used by the automated Media Studio test\",\"baseUrl\":\"$MOCK\",\"videoKind\":\"generic\",\"enabled\":true,\"requiresKey\":false,\"endpoints\":{\"video\":\"/videos\",\"videoStatus\":\"/videos/{id}\"}}" | json_field 'd["id"]')
[ -n "$PROVIDER" ] || { echo "could not create the temporary provider"; exit 1; }
curl -s -X POST "$BASE/api/providers/$PROVIDER/models" -H 'content-type: application/json' -d '{"id":"mock-video","kinds":["video"]}' >/dev/null

echo "== browser: image, video, Extend, sequence"
agent-browser set viewport 1440 900 >/dev/null 2>&1
agent-browser open "$BASE/studio" >/dev/null 2>&1
agent-browser wait --load networkidle >/dev/null 2>&1 || true
sleep 1.5
agent-browser console --clear >/dev/null 2>&1
python3 "$DIR/run_in_page.py" "$DIR/studio_test.js" "$SHOTS/studio-test.json" 240 || { echo "the in-page test did not report a result"; exit 1; }
if ! python3 "$DIR/show_result.py" "$SHOTS/studio-test.json" | tee "$SHOTS/studio-test.log"; then
  echo "STUDIO BROWSER TEST: FAILED (see scripts/shots/studio-test.log)"
  exit 1
fi
IDS=$(tail -1 "$SHOTS/studio-test.log")
ERRORS=$(agent-browser console 2>/dev/null | grep -ci "error\|uncaught" || true)
echo "  browser console errors/uncaught: $ERRORS"

echo "== sequence player (real click, so the browser allows autoplay)"
SEQUENCE='(() => { const vis = (el) => !!el && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); const name = (b) => (b.getAttribute("aria-label") || b.textContent || "").trim(); const item = [...document.querySelectorAll("button")].find((b) => vis(b) && /^video: Continue the scene/.test(name(b))); if (!item) return "not selected"; item.click(); return "selected"; })()'
agent-browser eval "$SEQUENCE" >/dev/null 2>&1
sleep 1
REF=$(agent-browser snapshot -i 2>/dev/null | grep 'button "Play sequence"' | grep -o 'ref=e[0-9]*' | cut -d= -f2 | head -1)
[ -n "$REF" ] || { echo "STUDIO BROWSER TEST: FAILED (no Play sequence button)"; exit 1; }
agent-browser click "@$REF" >/dev/null 2>&1
agent-browser eval '(async () => { const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const vis = (el) => !!el && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); const seen = []; let played = false; let ended = false; for (let i = 0; i < 40; i++) { await sleep(500); const v = [...document.querySelectorAll("video[controls]")].find(vis); if (!v) continue; const part = (document.body.innerText.match(/Sequence · part (\d) of (\d)/) || [])[1]; if (part && seen[seen.length - 1] !== part) seen.push(part); played = played || (!v.paused && v.currentTime > 0.3); ended = ended || v.ended; } const exit = [...document.querySelectorAll("button")].find((b) => vis(b) && /Exit sequence/.test(b.textContent)); if (exit) exit.click(); await sleep(500); return JSON.stringify({ played, ended, parts: seen, exited: !document.body.innerText.includes("Sequence · part") }); })()' --json 2>/dev/null | python3 -c "
import sys, json
raw = json.load(sys.stdin)
d = json.loads(raw['data']['result'])
ok = d['played'] and d['ended'] and d['parts'] == ['1', '2'] and d['exited']
print('  [%s] sequence player: played=%s ended=%s parts=%s exited=%s' % ('PASS' if ok else 'FAIL', d['played'], d['ended'], ','.join(d['parts']), d['exited']))
sys.exit(0 if ok else 1)
" || { echo "STUDIO BROWSER TEST: FAILED (sequence player)"; exit 1; }

echo "== the studio opens on a blank creation even when results exist"
agent-browser open "$BASE/studio" >/dev/null 2>&1
agent-browser wait --load networkidle >/dev/null 2>&1 || true
sleep 1.5
agent-browser eval '(() => { const vis = (el) => !!el && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }); return JSON.stringify({ blank: document.body.innerText.includes("What should we make today?"), selectedVideo: [...document.querySelectorAll("video[controls]")].some(vis), history: Number((document.body.innerText.match(/History\s*(\d+)/) || [])[1]) }); })()' --json 2>/dev/null | python3 -c "
import sys, json
raw = json.load(sys.stdin)
d = json.loads(raw['data']['result'])
ok = d['blank'] and not d['selectedVideo'] and d['history'] >= 3
print('  [%s] blank canvas after reload, nothing selected, %d creations in the history' % ('PASS' if ok else 'FAIL', d['history']))
sys.exit(0 if ok else 1)
" || { echo "STUDIO BROWSER TEST: FAILED (blank start after reload)"; exit 1; }

echo "== store, saved files, captured frame, other video API styles"
python3 "$DIR/verify_studio.py" "$BASE" "$PROVIDER" "$IDS" | tee "$SHOTS/studio-data.log"
RESULT=${PIPESTATUS[0]}
tail -1 "$SHOTS/studio-data.log" | python3 -c "import sys, json; print(' '.join(json.load(sys.stdin)['cleanup']))" > "$DIR/cleanup.json" 2>/dev/null

if [ "$RESULT" -eq 0 ] && [ "${ERRORS:-0}" -eq 0 ]; then
  echo "STUDIO TEST: PASSED"
else
  echo "STUDIO TEST: FAILED"
fi
exit "$RESULT"
