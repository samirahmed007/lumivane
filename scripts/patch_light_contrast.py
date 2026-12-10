#!/usr/bin/env python3
"""Light theme: nudge the few text tones that the audit measured just under 4.5:1 on tinted cards."""
from pathlib import Path

path = Path("src/app/globals.css")
css = path.read_text()


def replace(old, new, count=1):
    global css
    found = css.count(old)
    assert found == count, f"{old!r}: expected {count}, found {found}"
    css = css.replace(old, new)


# Secondary text on tinted (accent) cards was 4.42:1; the four grey families share one tone in light mode.
for family in ("slate", "gray", "zinc", "neutral"):
    replace(f"  --color-{family}-500: #5c6780;", f"  --color-{family}-500: #59647c;")
# Cyan text on cyan-tinted chips was 4.2-4.3:1 (the ring colour cyan-300 stays as it is).
replace("  --color-cyan-100: #0e7490;", "  --color-cyan-100: #0a5f78;")
replace("  --color-cyan-500: #0e7490;", "  --color-cyan-500: #0a5f78;")
replace('[data-theme="light"] .badge-cy { background: rgba(8, 145, 178, .12); color: #0e7490; }',
        '[data-theme="light"] .badge-cy { background: rgba(8, 145, 178, .12); color: #0a5f78; }')
replace('[data-theme="light"] .btn-ok { background: rgba(5, 150, 105, .12); color: #047857; }',
        '[data-theme="light"] .btn-ok { background: rgba(5, 150, 105, .12); color: #065f46; }')

path.write_text(css)
print("light theme text tones updated")
