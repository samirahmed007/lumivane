#!/usr/bin/env python3
"""Prints the result of the in-page Media Studio test (scripts/media/studio_test.js).

Usage: show_result.py <agent-browser eval --json output file>
Exit status 1 when the test stopped early or a boolean check failed.
"""
import json
import sys

raw = json.load(open(sys.argv[1]))
if not raw.get("success"):
    sys.exit("eval failed: " + json.dumps(raw.get("error"))[:400])
d = json.loads(raw["data"]["result"])
for line in d.get("log", []):
    print("  " + line)
false_checks = []
for k, v in d.get("checks", {}).items():
    if isinstance(v, bool):
        print(f"  [{'PASS' if v else 'FAIL'}] {k}")
        if not v:
            false_checks.append(k)
    else:
        print(f"  [info] {k}: {json.dumps(v)[:200]}")
print(json.dumps({"ok": d.get("ok") and not false_checks, "reason": d.get("reason") or ("failed: " + ", ".join(false_checks) if false_checks else None), "ids": d.get("ids")}))
sys.exit(0 if d.get("ok") and not false_checks else 1)
