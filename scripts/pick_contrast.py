#!/usr/bin/env python3
"""Pick dark-theme values for the secondary text tones (Tailwind slate-500 / slate-600).

The audit found text in these tones at 2.6-4.2:1 on the dark panels; the target is 4.5:1 everywhere they are used.
Prints the contrast of a few candidates on every background seen in the audit.
"""


def lum(hexc):
    rgb = [int(hexc[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    f = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in rgb]
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]


def contrast(a, b):
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


on500 = ["#10121a", "#0b0d13", "#090a0f", "#151823", "#16181f", "#202229", "#231b3c", "#1f1a36", "#191b23"]
on600 = ["#0b0d13", "#090a0f"]

print("slate-500 (used on panels and tinted cards)")
for c in ["#64748b", "#7e8ba0", "#8592a7", "#8a97ac", "#8d95a9", "#94a3b8"]:
    print(" ", c, " ".join(f"{contrast(c, b):.2f}" for b in on500))

print("slate-600 (used on the darkest surfaces)")
for c in ["#475569", "#5f6c82", "#66738a", "#6b7890", "#707d95"]:
    print(" ", c, " ".join(f"{contrast(c, b):.2f}" for b in on600))


def blend(fg, bg, a):
    out = "#"
    for i in (1, 3, 5):
        out += f"{round(int(fg[i:i + 2], 16) * a + int(bg[i:i + 2], 16) * (1 - a)):02x}"
    return out


print("light badges: text on tinted badge background (tint over white)")
for name, text, tint, a in [("warn", "#b45309", "#fbbf24", 0.12), ("ok", "#047857", "#34d399", 0.12), ("warn-800", "#92400e", "#fbbf24", 0.12), ("ok-800", "#065f46", "#34d399", 0.12),
                            ("err", "#be123c", "#e11d48", 0.10), ("acc", "#5b4bd6", "#6d5af5", 0.12), ("cy", "#0e7490", "#0e7490", 0.12)]:
    bg = blend(tint, "#ffffff", a)
    print(f"  {name:<9} {text} on {bg}: {contrast(text, bg):.2f}")

print("light follow-ups")
for label, cands, bgs in [
    ("badge-cy / cyan-100", ["#0e7490", "#0b6b85", "#0a5f78", "#08566d"], ["#d6e9f2", "#cee9f0"]),
    ("slate-500", ["#5c6780", "#59647c", "#566179"], ["#ffffff", "#e9dff9", "#f3f5fa"]),
    ("btn-ok", ["#047857", "#065f46"], ["#daece7"]),
]:
    for c in cands:
        print(f"  {label:<20} {c}: " + " ".join(f"{contrast(c, b):.2f}" for b in bgs))
