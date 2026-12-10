#!/usr/bin/env python3
"""Syntax colours: contrast of every highlight.js token on the code background, per theme.

Light background is --code-bg #f6f8fc (light theme), dark background is --code-bg #0c0e15 (dark theme).
Run without arguments to print the current values with two darker / brighter alternatives.
"""


def lum(hexc):
    rgb = [int(hexc[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    f = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in rgb]
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]


def contrast(a, b):
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def mix(hexc, other, amount):
    out = "#"
    for i in (1, 3, 5):
        a, b = int(hexc[i:i + 2], 16), int(other[i:i + 2], 16)
        out += f"{round(a + (b - a) * amount):02x}"
    return out


TOKENS = [
    ("comment", "#6b7694", "#64748b"),
    ("keyword/built_in/doctag", "#c792ea", "#7c3aed"),
    ("string/regexp/addition/attribute", "#a5e075", "#15803d"),
    ("number/symbol/bullet", "#f78c6c", "#c2410c"),
    ("title/section", "#82aaff", "#1d4ed8"),
    ("type/class", "#ffcb6b", "#a16207"),
    ("variable/name/tag", "#f07178", "#be123c"),
    ("attr/property", "#89ddff", "#0e7490"),
    ("meta", "#7f8aa8", "#475569"),
    ("deletion", "#fb7185", "#be123c"),
    ("inline code", "#d6ceff", "#d6ceff"),
]

print(f"{'token':<36}{'dark on #0c0e15':<44}{'light on #f6f8fc':<44}")
for name, dark, light in TOKENS:
    dark_alts = " ".join(f"{contrast(d, '#0c0e15'):.2f}" for d in [dark, mix(dark, "#ffffff", 0.2), mix(dark, "#ffffff", 0.35)])
    light_alts = " ".join(f"{contrast(c, '#f6f8fc'):.2f}" for c in [light, mix(light, "#000000", 0.15), mix(light, "#000000", 0.3)])
    print(f"{name:<36}{dark} {dark_alts:<33}{'':<4}{light} {light_alts:<28}")
    print(f"{'  (alternatives)':<36}{mix(dark, '#ffffff', 0.20)} / {mix(dark, '#ffffff', 0.35):<28}{'':<8}{mix(light, '#000000', 0.15)} / {mix(light, '#000000', 0.30)}")
