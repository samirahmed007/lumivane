#!/usr/bin/env bash
# Browser test of the packaged site (the production build that gets uploaded):
# unlock screen → wrong code is refused → right code opens the app → every page renders without console errors.
# Usage: scripts/publish/verify-browser.sh [http://127.0.0.1:13001]   (the packaged site must be running)
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

BASE="${1:-http://127.0.0.1:13001}"
CODE="$(tr -d '\n' < .zcode-site/access-code)"
FAILED=0
ok() { echo "ok    $1"; }
fail() { echo "FAIL  $1"; FAILED=1; }

# eval <js>: prints the result as JSON
evaljs() {
  agent-browser eval "$1" --json | python3 -c "import sys, json; print(json.dumps(json.load(sys.stdin)['data']['result'], ensure_ascii=False))"
}
expect() { # expect <label> <js expression> <python expression on value v>
  local value
  value="$(evaljs "$2")"
  if python3 -c "import sys, json; v = json.loads(sys.argv[1]); sys.exit(0 if ($3) else 1)" "$value"; then ok "$1"; else fail "$1 ($value)"; fi
}
errors() { agent-browser console 2>/dev/null | grep -ci "error" || true; }

agent-browser set viewport 375 812 >/dev/null 2>&1
agent-browser console --clear >/dev/null 2>&1
agent-browser open "$BASE/" >/dev/null 2>&1
agent-browser wait --load networkidle >/dev/null 2>&1
expect "phone: unlock screen fits the width" "document.documentElement.scrollWidth <= window.innerWidth" "v is True"
expect "unlock screen is shown" "document.querySelector('h1')?.textContent" "v == 'This site is private'"
expect "unlock screen uses the app's dark background" "getComputedStyle(document.body).backgroundColor" "v == 'rgb(9, 10, 15)'"
agent-browser console --clear >/dev/null 2>&1

agent-browser set viewport 1440 900 >/dev/null 2>&1
agent-browser fill "#code" "wrong-code" >/dev/null 2>&1
agent-browser click "#go" >/dev/null 2>&1
agent-browser wait 800 >/dev/null 2>&1
expect "wrong code shows an error and stays locked" "document.getElementById('err').textContent" "'not correct' in v"
n="$(errors)"
if [ "$n" = "0" ]; then ok "no console errors on the unlock screen"; else fail "$n console error line(s) on the unlock screen"; fi
agent-browser console --clear >/dev/null 2>&1

agent-browser fill "#code" "$CODE" >/dev/null 2>&1
agent-browser click "#go" >/dev/null 2>&1
agent-browser wait "nav" >/dev/null 2>&1
agent-browser wait --load networkidle >/dev/null 2>&1
expect "right code opens the app" "document.title" "v.startswith('Lumivane')"
expect "app navigation is present after unlocking" "!!document.querySelector('nav')" "v is True"

for page in "" playground studio providers skills routing gateway mcp settings about; do
  agent-browser console --clear >/dev/null 2>&1
  agent-browser open "$BASE/$page" >/dev/null 2>&1
  agent-browser wait --load networkidle >/dev/null 2>&1
  label="${page:-home}"
  expect "/$label renders the app" "document.querySelector('h1')?.textContent !== 'This site is private' && document.body.innerText.trim().length" "v is True or v > 100"
  n="$(errors)"
  if [ "$n" = "0" ]; then ok "/$label has no console errors"; else fail "/$label has $n console error line(s)"; fi
done

agent-browser close >/dev/null 2>&1
if [ "$FAILED" = "0" ]; then echo "ALL BROWSER CHECKS PASSED"; else echo "SOME BROWSER CHECKS FAILED"; exit 1; fi
