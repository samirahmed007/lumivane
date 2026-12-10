#!/usr/bin/env python3
"""Summarise audit-*.json files produced by audit.sh.
Usage: python3 scripts/audit_report.py <glob> [--all]
"""
import glob
import json
import sys

pat = sys.argv[1]
show_all = "--all" in sys.argv
for f in sorted(glob.glob(pat)):
    try:
        raw = json.load(open(f))
        d = json.loads(raw["data"]["result"])
    except Exception as e:  # noqa: BLE001
        print(f, "unreadable:", e)
        continue
    print(f"\n=== {f.split('/')[-1]}  theme={d['theme']} mode={d['mode']} scheme={d['scheme']} meta={d['metaTheme']} body={d['bodyBg']} docOverflow={d.get('docOverflow')}")
    lc = d["lowContrast"]
    print(f"  low-contrast text: {len(lc)}")
    for x in (lc if show_all else lc[:28]):
        print(f"   {x['ratio']:>5}  {x['fg']} on {x['bg']}  {x['size']}px  <{x['tag']} class=\"{x['cls'][:95]}\"> {x['text']!r}")
    if d["overflowX"]:
        print(f"  overflow-x elements: {len(d['overflowX'])}")
        for x in d["overflowX"][:8]:
            print("   ", x)
    print(f"  overlapping buttons: {len(d['overlappingButtons'])}")
    for x in d["overlappingButtons"][:10]:
        print("   ", x)
    print(f"  unnamed buttons: {d['unnamedButtons']}")
    tg = d["toggles"]
    print(f"  collapse/expand controls: {len(tg)}")
    for x in tg:
        print("   ", x)
