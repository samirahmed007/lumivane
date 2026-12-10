#!/usr/bin/env bash
# Sends a prompt that produces a long code block and checks that "Show" expands it while the run is still streaming.
# Usage: scripts/verify_stream_show.sh [http://localhost:3000]
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
BASE="${1:-http://localhost:3000}"
PROMPT="Write a complete Python module todo.py for a command-line to-do app using argparse. It needs add, list, done and remove commands, docstrings, type hints, a small JSON file store and a usage example in comments. Reply with the code block only."

agent-browser set viewport 1440 900 >/dev/null 2>&1
agent-browser open "$BASE/playground" >/dev/null 2>&1
agent-browser wait --load networkidle >/dev/null 2>&1
sleep 1.5
agent-browser console --clear >/dev/null 2>&1
agent-browser fill "textarea" "$PROMPT" >/dev/null 2>&1
agent-browser click 'button[aria-label="Send message"]' >/dev/null 2>&1
agent-browser eval "$(cat scripts/stream_show.js)" --json | python3 -c "
import sys, json
raw = json.load(sys.stdin)
if not raw.get('success'):
    sys.exit('eval failed: ' + json.dumps(raw.get('error'))[:300])
d = json.loads(raw['data']['result'])
for line in d.get('log', []):
    print('  ' + line)
print('STREAM SHOW TEST: ' + ('PASSED' if d.get('ok') else 'FAILED ' + d.get('reason', 'see log above')))
sys.exit(0 if d.get('ok') else 1)
"
