#!/usr/bin/env python3
"""One-off patch: replace the per-class light-mode remap block in globals.css
(everything from the LIGHT-MODE UTILITY REMAPS marker to EOF) with the
component-level refinements + shared markdown/code styles."""
import pathlib

p = pathlib.Path("/home/z/my-project/src/app/globals.css")
s = p.read_text(encoding="utf-8")
marker = "/* ══════════════ LIGHT-MODE UTILITY REMAPS ══════════════"
i = s.index(marker)
tail = r'''/* ══════════════ LIGHT-MODE COMPONENT REFINEMENTS ══════════════
   Colours are driven by the palette remap above; these are the few
   hand-written component colours that need their own light value. */
[data-theme="light"] .btn-danger { background: rgba(225, 29, 72, .1); color: #be123c; }
[data-theme="light"] .btn-danger:hover { background: rgba(225, 29, 72, .18); }
[data-theme="light"] .btn-ok { background: rgba(5, 150, 105, .12); color: #047857; }
[data-theme="light"] .btn-ok:hover { background: rgba(5, 150, 105, .2); }
[data-theme="light"] .btn-primary { background: linear-gradient(135deg, #6d5af5, #4a63e8 60%, #0369a1); box-shadow: 0 6px 22px -10px rgba(109, 90, 245, .6); }
[data-theme="light"] .btn-primary:hover { background: linear-gradient(135deg, #6d5af5, #4a63e8 60%, #0369a1); }
[data-theme="light"] .ptoggle:hover { box-shadow: 0 0 0 1px rgba(255, 255, 255, .3), 0 8px 22px -4px rgba(109, 90, 245, .5); }
[data-theme="light"] .hljs-keyword, [data-theme="light"] .hljs-selector-tag, [data-theme="light"] .hljs-literal { color: #7c3aed; }
[data-theme="light"] .hljs-string, [data-theme="light"] .hljs-regexp, [data-theme="light"] .hljs-addition, [data-theme="light"] .hljs-attribute { color: #15803d; }
[data-theme="light"] .hljs-number, [data-theme="light"] .hljs-symbol, [data-theme="light"] .hljs-bullet { color: #c2410c; }
[data-theme="light"] .hljs-title, [data-theme="light"] .hljs-section, [data-theme="light"] .hljs-title.function_ { color: #1d4ed8; }
[data-theme="light"] .hljs-type, [data-theme="light"] .hljs-class .hljs-title, [data-theme="light"] .hljs-title.class_ { color: #a16207; }
[data-theme="light"] .hljs-variable, [data-theme="light"] .hljs-template-variable, [data-theme="light"] .hljs-name, [data-theme="light"] .hljs-tag { color: #be123c; }
[data-theme="light"] .hljs-attr, [data-theme="light"] .hljs-property { color: #0e7490; }
[data-theme="light"] .hljs-comment, [data-theme="light"] .hljs-quote { color: #64748b; }
[data-theme="light"] .hljs-meta { color: #475569; }
[data-theme="light"] .hljs-deletion { color: #be123c; }
[data-theme="light"] .mermaid-err { color: #be123c; }
[data-theme="light"] select.input { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23475569' stroke-width='2.5' stroke-linecap='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E"); }
[data-theme="light"] .md blockquote { background: rgba(109, 90, 245, .05); }
[data-theme="light"] .mermaid-box { background: var(--panel2); }

/* ── segmented tabs (the active pill follows the theme) ── */
.tabbar { display: inline-flex; gap: .2rem; padding: .25rem; border-radius: .8rem; background: var(--tab-track); box-shadow: inset 0 0 0 1px var(--border); }
.tabbar > button { display: inline-flex; align-items: center; gap: .35rem; padding: 0 .75rem; height: 2rem; border-radius: .6rem; font-size: .75rem; font-weight: 500; transition: background-color .15s ease, color .15s ease, box-shadow .15s ease; color: var(--muted); white-space: nowrap; cursor: pointer; }
.tabbar > button:hover { color: var(--text); background: var(--surface); }
.tabbar > button[aria-selected="true"] { background: var(--tab-on); color: var(--text); box-shadow: 0 0 0 1px var(--tab-on-ring), 0 2px 8px -2px var(--shadow); font-weight: 600; }

/* ── code block collapse fade ── */
.code-fade::after { content: ""; position: sticky; left: 0; bottom: 0; display: block; height: 3.25rem; margin-top: -3.25rem; background: linear-gradient(to bottom, transparent, var(--code-bg)); pointer-events: none; }

/* ── image lightbox ── */
.lightbox { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: 1.5rem; background: rgba(0, 0, 0, .82); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); animation: fadeIn .18s ease both; cursor: zoom-out; }
.lightbox img { max-width: 100%; max-height: 100%; border-radius: 14px; box-shadow: 0 30px 80px -20px rgba(0, 0, 0, .8); }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }

/* ── markdown extras ── */
.md .katex { font-size: 1.06em; }
.md .katex-display { margin: 1em 0; overflow-x: auto; overflow-y: hidden; padding: .35em 0; }
.md ul.contains-task-list, .md ol.contains-task-list { list-style: none; padding-left: .3em; }
.md li.task-list-item { display: flex; align-items: flex-start; gap: .6em; }
.md li.task-list-item > input { margin: .4em 0 0; accent-color: var(--accent); flex: none; width: 1rem; height: 1rem; }
.md .footnotes { margin-top: 1.6em; padding-top: .9em; border-top: 1px solid var(--line); font-size: .84rem; color: var(--muted); }
.md .footnotes ol { padding-left: 1.3em; }
.md .footnotes li { margin: .35em 0; }
.md .data-footnote-backref { text-decoration: none; }
.md sup a[data-footnote-ref] { text-decoration: none; font-weight: 600; }
.md details { border: 1px solid var(--line); border-radius: 12px; padding: .5em 1em; margin: .8em 0; background: var(--inset); }
.md summary { font-weight: 600; cursor: pointer; }
.md video, .md audio { max-width: 100%; border-radius: 12px; margin: .6em 0; }
.md audio { width: 100%; }
.md mark { background: rgba(251, 191, 36, .32); color: inherit; border-radius: 4px; padding: 0 .15em; }
.md sub, .md sup { line-height: 0; }
.md table th { position: static; }
.md .md-table-wrap th { position: sticky; top: 0; z-index: 1; }
.md-figure { position: relative; display: inline-block; max-width: 100%; }
.md-figure img { display: block; cursor: zoom-in; }
.md-media-card { display: flex; align-items: center; gap: .7rem; margin: .7em 0; padding: .6rem .8rem; border-radius: 12px; background: var(--surface); box-shadow: inset 0 0 0 1px var(--border); font-size: .85rem; }
.md-media-card video { margin: 0; border-radius: 8px; }
'''
p.write_text(s[:i] + tail, encoding="utf-8")
print("patched", p, "lines:", len(p.read_text(encoding="utf-8").splitlines()))
