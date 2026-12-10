#!/usr/bin/env python3
"""List every colour-related Tailwind utility class used in src/ (with counts and files).
Usage: python3 scripts/color_usage.py [filter-regex]
"""
import collections
import glob
import re
import sys

pat = re.compile(r"(?<![\w-])((?:[a-z-]+:)*-?(?:text|bg|border|ring|from|to|via|fill|stroke|shadow|outline|decoration|divide|accent|caret|placeholder)-(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d{2,3})?(?:/\d{1,3}|/\[\.\d+\])?)(?![\w-])")
flt = re.compile(sys.argv[1]) if len(sys.argv) > 1 else None
use = collections.defaultdict(collections.Counter)
for f in glob.glob("src/**/*.tsx", recursive=True) + glob.glob("src/**/*.ts", recursive=True):
    s = open(f, encoding="utf-8").read()
    for m in pat.finditer(s):
        use[m.group(1)][f.split("/")[-1]] += 1
rows = sorted(use.items(), key=lambda kv: (-sum(kv[1].values()), kv[0]))
for k, files in rows:
    if flt and not flt.search(k):
        continue
    print(f"{sum(files.values()):4d}  {k:48s} {dict(files.most_common(6))}")
print("total unique:", len(rows))
