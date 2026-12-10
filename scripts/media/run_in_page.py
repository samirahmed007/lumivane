#!/usr/bin/env python3
"""Starts the in-page Media Studio test and waits for its result.

The run takes about a minute, longer than the browser tool's own command timeout, so the page keeps the
promise and this script polls for it. The output file has the same shape as `agent-browser eval --json`.

Usage: run_in_page.py <test js> <output json> [timeout seconds]
"""
import json
import subprocess
import sys
import time
from pathlib import Path

script, out = sys.argv[1], sys.argv[2]
limit = int(sys.argv[3]) if len(sys.argv) > 3 else 240


def eval_js(code):
    for _ in range(3):
        r = subprocess.run(["agent-browser", "eval", code, "--json"], capture_output=True, text=True)
        try:
            return json.loads(r.stdout)
        except ValueError:
            time.sleep(1)
    return {"success": False, "error": "no answer from the browser tool"}


start = eval_js(
    Path(script).read_text()
    + '\nwindow.__studioResult = null; window.__studioRun().then((r) => { window.__studioResult = r; },'
    + '(e) => { window.__studioResult = { ok: false, reason: "the test threw: " + ((e && e.message) || String(e)) }; }); "started"'
)
if not start.get("success") or start.get("data", {}).get("result") != "started":
    Path(out).write_text(json.dumps(start))
    sys.exit(1)

deadline = time.time() + limit
raw = None
while time.time() < deadline:
    time.sleep(2)
    raw = eval_js("JSON.stringify(window.__studioResult === undefined ? null : window.__studioResult)")
    if raw.get("success") and raw["data"].get("result") not in (None, "null"):
        break
else:
    Path(out).write_text(json.dumps({"success": False, "error": f"the test did not finish within {limit} s"}))
    sys.exit(1)
Path(out).write_text(json.dumps(raw))
sys.exit(0)
