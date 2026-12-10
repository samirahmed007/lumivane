#!/usr/bin/env python3
"""Pick light-theme palette values: print WCAG contrast of candidates on white, page bg and own tint."""

def lum(c):
    f = lambda v: v / 255 / 12.92 if v / 255 <= 0.03928 else ((v / 255 + 0.055) / 1.055) ** 2.4
    r, g, b = (int(c[i:i + 2], 16) for i in (1, 3, 5))
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)


def cr(a, b):
    l1, l2 = sorted((lum(a), lum(b)), reverse=True)
    return (l1 + 0.05) / (l2 + 0.05)


def tint(c, a, base=(255, 255, 255)):
    r, g, b = (int(c[i:i + 2], 16) for i in (1, 3, 5))
    return "#%02x%02x%02x" % (round(r * a + base[0] * (1 - a)), round(g * a + base[1] * (1 - a)), round(b * a + base[2] * (1 - a)))


cands = {
    "violet-100/200": ["#4c1d95", "#5b21b6", "#6d28d9"],
    "violet-300": ["#6d28d9", "#5b21b6", "#7c3aed"],
    "violet-400": ["#7c3aed", "#8b5cf6", "#6d28d9"],
    "violet-500": ["#7c3aed", "#6d28d9"],
    "cyan": ["#0e7490", "#0e7490", "#0891b2", "#06b6d4"],
    "sky-300": ["#0369a1", "#075985"],
    "sky-400": ["#0284c7", "#0369a1", "#0ea5e9"],
    "emerald": ["#047857", "#065f46", "#059669", "#10b981"],
    "rose": ["#be123c", "#e11d48", "#9f1239"],
    "amber": ["#b45309", "#92400e", "#9a3412", "#d97706"],
    "fuchsia": ["#a21caf", "#86198f", "#c026d3"],
    "slate-400": ["#475569", "#4a5568"],
    "slate-500": ["#64748b", "#5b6780", "#556176", "#5c6780"],
    "slate-600": ["#64748b", "#5f6b80", "#5b6780"],
    "slate-700": ["#7c8798", "#94a3b8"],
}
for k, v in cands.items():
    for c in v:
        print(f"{k:14s} {c}  white {cr(c, '#ffffff'):.2f}  page {cr(c, '#f3f5fa'):.2f}  tint15 {cr(c, tint(c, 0.15)):.2f}  tint25 {cr(c, tint(c, 0.25)):.2f}  white-on-it {cr('#ffffff', c):.2f}")
