#!/usr/bin/env python3
"""List identifiers imported from lucide-react / local modules that never appear again in the file body."""
import pathlib, re, sys

for path in sys.argv[1:]:
    p = pathlib.Path(path)
    s = p.read_text(encoding="utf-8")
    body = "\n".join(l for l in s.splitlines() if not l.startswith("import "))
    unused = []
    for m in re.finditer(r"import \{([^}]+)\} from \"([^\"]+)\";", s):
        names = [n.strip().split(" as ")[-1].strip() for n in m.group(1).split(",") if n.strip()]
        for n in names:
            if not re.search(r"\b" + re.escape(n) + r"\b", body):
                unused.append(f"{n} ({m.group(2)})")
    print(p.name, "->", ", ".join(unused) or "none")
