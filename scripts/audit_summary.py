#!/usr/bin/env python3
"""One line per audit file: low-contrast findings with and without the known gradient false positives
(`.gradient-text` and `.btn-primary` draw their colour with a gradient, which the audit cannot measure),
unnamed controls, and horizontal overflow. Usage: python3 scripts/audit_summary.py [glob]"""
import glob
import json
import re
import sys

pattern = sys.argv[1] if len(sys.argv) > 1 else "scripts/shots/audit-*.json"
as_list = lambda v: v if isinstance(v, list) else ([] if v in (None, 0) else [v])
worst = 0
for f in sorted(glob.glob(pattern)):
    name = f.split("/")[-1].replace(".json", "")
    try:
        raw = json.load(open(f))
        d = json.loads(raw["data"]["result"]) if isinstance(raw, dict) and "data" in raw else raw
    except Exception as e:  # a page that failed to load leaves no usable result
        print(f"{name:<40} UNREADABLE {str(e)[:60]}")
        worst = max(worst, 2)
        continue
    low = as_list(d.get("lowContrast"))
    real = [x for x in low if not re.search(r"gradient-text|btn-primary", json.dumps(x))]
    unnamed, overflow = len(as_list(d.get("unnamedButtons"))), d.get("overflowX") or d.get("docOverflow")
    worst = max(worst, 1 if real or unnamed or overflow else 0)
    print(f"{name:<40} low-contrast {len(low):>2} (gradient only {len(low) - len(real):>2}, other {len(real)}) · unnamed {unnamed} · overflow {overflow}")
    for x in real[:3]:
        print("      " + json.dumps(x)[:170])
print("RESULT:", "CLEAN (only the gradient entries the audit cannot measure)" if worst == 0 else "FINDINGS — see lines above")
sys.exit(worst)
