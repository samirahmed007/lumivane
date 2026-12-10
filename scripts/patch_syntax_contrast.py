#!/usr/bin/env python3
"""Code block syntax colours: fixes from the contrast audit.

- Light theme: built-ins (dict, print, len ...) and doctags kept the dark lavender because the light override
  of the keyword rule listed only three of the five tokens (2.3:1 on the light code background).
- Comments sat just under 4.5:1 in both themes.
"""
from pathlib import Path

path = Path("src/app/globals.css")
css = path.read_text()


def replace(old, new):
    global css
    found = css.count(old)
    assert found == 1, f"{old!r}: expected 1, found {found}"
    css = css.replace(old, new)


replace(".hljs-comment, .hljs-quote { color: #6b7694;", ".hljs-comment, .hljs-quote { color: #7f8aa8;")
replace('[data-theme="light"] .hljs-keyword, [data-theme="light"] .hljs-selector-tag, [data-theme="light"] .hljs-literal { color: #7c3aed; }',
        '[data-theme="light"] .hljs-keyword, [data-theme="light"] .hljs-selector-tag, [data-theme="light"] .hljs-literal, [data-theme="light"] .hljs-built_in, [data-theme="light"] .hljs-doctag { color: #7c3aed; }')
replace('[data-theme="light"] .hljs-comment, [data-theme="light"] .hljs-quote { color: #64748b; }',
        '[data-theme="light"] .hljs-comment, [data-theme="light"] .hljs-quote { color: #556376; }')

path.write_text(css)
print("syntax colours updated")
