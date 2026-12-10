#!/usr/bin/env python3
"""ModelPicker: single rotating chevron for the group toggles and the trigger, Row lifted out
of render (stable component identity), `ref` prop renamed (it collided with React's ref)."""
import pathlib

p = pathlib.Path("/home/z/my-project/src/components/ModelPicker.tsx")
s = p.read_text(encoding="utf-8")


def rep(old, new, count=1):
    global s
    assert s.count(old) == count, (old[:70], s.count(old))
    s = s.replace(old, new)


rep('import { Brain, ChevronsUpDown, ChevronsDownUp, Eye, Layers, Search, Sparkles, Wrench, Zap } from "lucide-react";',
    'import { Brain, Eye, Layers, Search, Sparkles, Wrench, Zap } from "lucide-react";')
rep('import { cx, useApi, useIsMobile } from "@/lib/client";',
    'import { cx, useApi, useIsMobile } from "@/lib/client";\nimport { Chevron } from "./ui";')

rep('''/** Searchable, collapsible-by-provider model list. */''',
'''function Row({ mref, title, sub, badges, active, onPick }: { mref: string; title: string; sub?: string; badges?: React.ReactNode; active: boolean; onPick: (ref: string) => void }) {
  return (
    <button type="button" onClick={() => onPick(mref)} className={cx("w-full text-left flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition", active ? "bg-violet-500/20 text-[color:var(--on-tint)]" : "hover:bg-white/[.07] text-slate-200")}>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{title}</div>
        {sub && <div className="truncate text-[11px] text-slate-500">{sub}</div>}
      </div>
      {badges}
      {active && <span className="size-2 rounded-full bg-violet-400 shrink-0" />}
    </button>
  );
}

/** Searchable, collapsible-by-provider model list. */''')

rep('''  const Row = ({ ref, title, sub, badges }: { ref: string; title: string; sub?: string; badges?: React.ReactNode }) => (
    <button onClick={() => onPick(ref, data?.items.find((i) => i.ref === ref))} className={cx("w-full text-left flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition", value === ref ? "bg-violet-500/20 text-[color:var(--on-tint)]" : "hover:bg-white/[.07] text-slate-200")}>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{title}</div>
        {sub && <div className="truncate text-[11px] text-slate-500">{sub}</div>}
      </div>
      {badges}
      {value === ref && <span className="size-2 rounded-full bg-violet-400 shrink-0" />}
    </button>
  );
  return (''',
'''  const pick = (ref: string) => onPick(ref, data?.items.find((i) => i.ref === ref));
  return (''')

rep('''{showAuto && <Row ref="auto" title="Auto"''', '''{showAuto && <Row mref="auto" active={value === "auto"} onPick={pick} title="Auto"''')
rep('''<Row key={c.ref} ref={c.ref} title={c.name} sub={`${c.count} models in chain`} />''',
    '''<Row key={c.ref} mref={c.ref} active={value === c.ref} onPick={pick} title={c.name} sub={`${c.count} models in chain`} />''')
rep('''              <button onClick={() => setClosed({ ...closed, [pid]: !closed[pid] })} className="w-full flex items-center gap-1.5 px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:text-slate-300">
                {isClosed ? <ChevronsDownUp className="size-3" strokeWidth={2.1} /> : <ChevronsUpDown className="size-3" strokeWidth={2.1} />}''',
'''              <button type="button" aria-expanded={!isClosed} onClick={() => setClosed({ ...closed, [pid]: !closed[pid] })} className="w-full flex items-center gap-1.5 px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:text-slate-300">
                <Chevron open={!isClosed} className="size-3" />''')
rep('''                  <Row key={it.ref} ref={it.ref} title={it.name} sub={it.modelId !== it.name ? it.modelId : undefined} badges={''',
    '''                  <Row key={it.ref} mref={it.ref} active={value === it.ref} onPick={pick} title={it.name} sub={it.modelId !== it.name ? it.modelId : undefined} badges={''')
rep('''      <button onClick={() => setOpen(!open)} className="btn max-w-full h-9 pl-2.5 pr-2 gap-2 bg-white/[.06]">''',
    '''      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} className="btn max-w-full h-9 pl-2.5 pr-2 gap-2 bg-white/[.06]">''')
rep('''        <ChevronsUpDown className={cx("size-3.5 text-slate-400 transition-transform shrink-0", open && "rotate-180")} strokeWidth={2.1} />''',
    '''        <Chevron open={open} className="size-3.5 text-slate-400" />''')
p.write_text(s, encoding="utf-8")
print("patched ModelPicker")
