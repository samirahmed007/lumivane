#!/usr/bin/env python3
"""Composer: theme-aware send/stop buttons and card shadow, style skills chosen by category, a11y labels."""
import pathlib

def patch(path, pairs):
    p = pathlib.Path(path)
    s = p.read_text(encoding="utf-8")
    for old, new in pairs:
        assert s.count(old) == 1, (path, old[:70], s.count(old))
        s = s.replace(old, new)
    p.write_text(s, encoding="utf-8")

patch("/home/z/my-project/src/components/playground/Composer.tsx", [
('''className={cx("relative max-w-3xl mx-auto rounded-[22px] bg-[var(--panel2)] transition shadow-[0_0_0_1px_rgba(255,255,255,.09),0_18px_50px_-20px_rgba(0,0,0,.9)] focus-within:shadow-[0_0_0_1.5px_rgba(139,124,255,.6),0_18px_50px_-20px_rgba(124,108,255,.35)]", drag && "ring-2 ring-violet-4''',
 '''className={cx("composer relative max-w-3xl mx-auto rounded-[22px] bg-[var(--panel2)] transition", drag && "ring-2 ring-violet-4'''),
('''<button onClick={() => setAtts(atts.filter((_, k) => k !== i))} className="size-5 rounded-md hover:bg-white/15 grid place-items-center"><X className="size-3" /></button>''',
 '''<button onClick={() => setAtts(atts.filter((_, k) => k !== i))} className="size-5 rounded-md hover:bg-white/15 grid place-items-center" aria-label={`Remove ${a.name}`}><X className="size-3" /></button>'''),
('''{skills.filter((s) => ["caveman", "ultracave"].includes(s.name) || s.category === "Style").map((s) => (''',
 '''{skills.filter((s) => s.category === "Style").map((s) => ('''),
('''<button onClick={onStop} className="size-9 rounded-full grid place-items-center bg-white text-[#0f172a] hover:scale-105 transition" title="Stop">''',
 '''<button onClick={onStop} className="size-9 rounded-full grid place-items-center bg-[var(--text)] text-[var(--bg)] hover:scale-105 transition" title="Stop generating" aria-label="Stop generating">'''),
('''canSend ? "bg-gradient-to-br from-violet-500 to-sky-400 text-white shadow-[0_6px_20px_-6px_rgba(124,108,255,.9)] hover:scale-105" : "bg-white/[.07] text-slate-500")} title="Send">''',
 '''canSend ? "btn-send hover:scale-105" : "bg-white/[.07] text-slate-500")} title="Send" aria-label="Send message">'''),
])

patch("/home/z/my-project/src/components/ThemeSwitch.tsx", [
('''on ? "bg-gradient-to-br from-violet-500 to-sky-400 text-white shadow" :''', '''on ? "btn-send text-[#fff]" :'''),
('''on ? "bg-gradient-to-br from-violet-500 to-sky-400 text-white" :''', '''on ? "btn-send text-[#fff]" :'''),
])
print("ok")
