#!/usr/bin/env python3
"""Side panels: clamp the responsive max-width to the content's minimum so nothing is clipped on narrow desktops."""
import pathlib

def patch(path, pairs):
    p = pathlib.Path(path)
    s = p.read_text(encoding="utf-8")
    for old, new in pairs:
        assert s.count(old) == 1, (path, old[:70], s.count(old))
        s = s.replace(old, new)
    p.write_text(s, encoding="utf-8")

patch("/home/z/my-project/src/components/pages/Providers.tsx", [
    ('maxWidth: rail ? "min(40%, 480px)" : 0', 'maxWidth: rail ? "clamp(240px, 40%, 480px)" : 0'),
    ('<div className="h-full flex flex-col min-w-0" style={{ minWidth: 240 }}>', '<div className="h-full flex flex-col min-w-0" style={{ minWidth: 220 }}>'),
])
patch("/home/z/my-project/src/components/pages/Playground.tsx", [
    ('maxWidth: histOpen ? "min(38%, 460px)" : 0', 'maxWidth: histOpen ? "clamp(220px, 38%, 460px)" : 0'),
])
print("ok")
