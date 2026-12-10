#!/usr/bin/env python3
"""MCP page: single chevron for card collapse, theme-safe inset, named controls."""
import pathlib

def patch(path, pairs):
    p = pathlib.Path(path)
    s = p.read_text(encoding="utf-8")
    for old, new in pairs:
        assert s.count(old) == 1, (path, old[:70], s.count(old))
        s = s.replace(old, new)
    p.write_text(s, encoding="utf-8")

patch("/home/z/my-project/src/components/pages/Mcp.tsx", [
('import { Check, ChevronsUpDown, ChevronsDownUp, Edit3, FlaskConical, Plug, Plus, PlugZap, Power, Trash2, Wrench, X } from "lucide-react";',
 'import { Check, Edit3, FlaskConical, Plug, Plus, PlugZap, Power, RefreshCw, Trash2, Wrench } from "lucide-react";'),
('import { Field, Modal, PageHeader, Spinner, Switch } from "../ui";', 'import { Chevron, Field, Modal, PageHeader, Spinner, Switch } from "../ui";'),
('''        <Switch on={s.enabled} onChange={async (v) => { await api(`/mcp/${s.id}`, { method: "PUT", body: { enabled: v } }); reload(); }} />
        {open ? <ChevronsUpDown className="size-4 text-slate-500" strokeWidth={2.1} /> : <ChevronsDownUp className="size-4 text-slate-500" strokeWidth={2.1} />}''',
 '''        <Switch on={s.enabled} title={`${s.enabled ? "Disable" : "Enable"} ${s.name}`} onChange={async (v) => { await api(`/mcp/${s.id}`, { method: "PUT", body: { enabled: v } }); reload(); }} />
        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${s.name} details`} title={`${open ? "Collapse" : "Expand"} details`}>
          <Chevron open={open} className="size-4 text-slate-500" />
        </button>'''),
('''<div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 rounded-xl bg-black/25 mb-3">''', '''<div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 rounded-xl bg-[var(--inset)] mb-3">'''),
('''<button className="btn" onClick={() => reload(true)}>Refresh</button>''', '''<button className="btn" onClick={() => reload(true)}><RefreshCw className="size-4" /> Refresh</button>'''),
])
patch("/home/z/my-project/src/components/ui.tsx", [
('''<button type="button" role="switch" aria-checked={on} title={title} disabled={disabled}''',
 '''<button type="button" role="switch" aria-checked={on} title={title} aria-label={title} disabled={disabled}'''),
])
print("ok")

patch("/home/z/my-project/src/components/pages/Gateway.tsx", [
('import { Field, PageHeader, Switch, Tabs } from "../ui";', 'import { Chevron, Field, PageHeader, Switch, Tabs } from "../ui";'),
('''<button className="btn btn-icon" onClick={() => copyText(value, `${label} copied`)}><Copy className="size-4" /></button>''',
 '''<button className="btn btn-icon" onClick={() => copyText(value, `${label} copied`)} title={`Copy ${label}`} aria-label={`Copy ${label}`}><Copy className="size-4" /></button>'''),
('''<Switch on={k.enabled} onChange={async (v) => { await api(`/keys/${k.id}`, { method: "PUT", body: { enabled: v } }); reload(); }} />
        <button className="btn btn-sm btn-icon" onClick={() => setShow(!show)} title={show ? "Hide" : "Show"}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
        <button className="btn btn-sm btn-icon" onClick={() => copyText(k.key, "API key copied")} title="Copy"><Copy className="size-4" /></button>''',
 '''<Switch on={k.enabled} title={`${k.enabled ? "Disable" : "Enable"} key ${k.name}`} onChange={async (v) => { await api(`/keys/${k.id}`, { method: "PUT", body: { enabled: v } }); reload(); }} />
        <button className="btn btn-sm btn-icon" onClick={() => setShow(!show)} title={show ? "Hide key" : "Reveal key"} aria-label={show ? "Hide key" : "Reveal key"} aria-pressed={show}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
        <button className="btn btn-sm btn-icon" onClick={() => copyText(k.key, "API key copied")} title="Copy key" aria-label="Copy API key"><Copy className="size-4" /></button>'''),
('''title="Delete"><Trash2 className="size-4" /></button>''', '''title="Delete key" aria-label="Delete key"><Trash2 className="size-4" /></button>'''),
('''<div className="mt-2.5 font-mono text-xs px-3 py-2 rounded-lg bg-black/30 break-all select-all">''', '''<div className="mt-2.5 font-mono text-xs px-3 py-2 rounded-lg bg-[var(--code-bg)] text-[color:var(--code-text)] break-all select-all">'''),
('''<Switch on={settings.data?.gatewayRequireAuth ?? true} onChange=''', '''<Switch on={settings.data?.gatewayRequireAuth ?? true} title="Require API key" onChange='''),
('''<Switch on={settings.data?.gatewayUnknownModel === "default"} onChange=''', '''<Switch on={settings.data?.gatewayUnknownModel === "default"} title="Route unknown model names to the default model" onChange='''),
('''<button className="text-xs text-slate-400 hover:text-[color:var(--text)] mt-3" onClick={() => setShowAll(!showAll)}>{showAll ? "Hide" : "Show"} direct model IDs (<code>provider/model</code>)</button>''',
 '''<button type="button" className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-[color:var(--text)] mt-3" onClick={() => setShowAll(!showAll)} aria-expanded={showAll}><Chevron open={showAll} className="size-3.5" />{showAll ? "Hide" : "Show"} direct model IDs (<code>provider/model</code>)</button>'''),
('''<pre className="rounded-xl bg-black/40 p-4 text-xs font-mono overflow-x-auto leading-relaxed text-slate-300 whitespace-pre-wrap break-all">''',
 '''<pre className="rounded-xl bg-[var(--code-bg)] p-4 pr-24 text-xs font-mono overflow-x-auto leading-relaxed text-[color:var(--code-text)] whitespace-pre-wrap break-all">'''),
])
print("gateway ok")
