#!/usr/bin/env python3
"""Group the low-contrast findings of audit-*.json files by text colour and palette class.

Usage: python3 scripts/audit_groups.py "<glob>"      e.g. "scripts/shots/audit-dark-*.json"
"""
import glob
import json
import re
import sys
from collections import Counter

for f in sorted(glob.glob(sys.argv[1])):
    try:
        raw = json.load(open(f))
        d = json.loads(raw["data"]["result"])
    except Exception as e:  # noqa: BLE001
        print(f, "unreadable:", e)
        continue

    groups = Counter()
    samples = {}
    for x in d["lowContrast"]:
        m = re.search(r"\b(text|border)-(slate|gray|zinc|neutral)-(\d{3})\b", x["cls"])
        token = f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else "(no palette class)"
        key = (token, x["fg"], x["bg"])
        groups[key] += 1
        samples.setdefault(key, (x["ratio"], x["size"], x["text"]))
    print(f"\n=== {f.split('/')[-1]}")
    for (token, fg, bg), n in groups.most_common():
        ratio, size, text = samples[(token, fg, bg)]
        print(f"  {n:>2}x  {token:<18} {fg} on {bg}  min {ratio}  {text!r}")
