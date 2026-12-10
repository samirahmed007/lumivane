"use client";
import { Brain, Eye, Layers, Search, Sparkles, Wrench, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cx, useApi, useIsMobile } from "@/lib/client";
import { Chevron } from "./ui";

export interface ModelItem {
  ref: string;
  providerId: string;
  providerName: string;
  category: string;
  modelId: string;
  name: string;
  vision?: boolean;
  reasoning?: boolean;
  tools?: boolean;
  isDefault?: boolean;
}
interface ModelsResp {
  items: ModelItem[];
  combos: { ref: string; name: string; count: number }[];
  defaultRef: string;
  lastRef?: string;
}

export function useModels(kind: "chat" | "image" | "video") {
  return useApi<ModelsResp>(`/models?kind=${kind}`);
}

export function labelFor(data: ModelsResp | null, ref: string): string {
  if (!ref) return "Select a model…";
  if (ref === "auto") return "Auto · fallback chain";
  if (ref.startsWith("combo::")) return ref.slice(7);
  const it = data?.items.find((i) => i.ref === ref);
  if (it) return it.name;
  return ref.split("::")[1] || ref;
}

function Row({ mref, title, sub, badges, active, onPick }: { mref: string; title: string; sub?: string; badges?: React.ReactNode; active: boolean; onPick: (ref: string) => void }) {
  return (
    <button type="button" onClick={() => onPick(mref)} className={cx("w-full text-left flex items-center gap-2 px-3 py-2 rounded-xl text-[13px] transition", active ? "bg-violet-500/20 text-[color:var(--on-tint)]" : "hover:bg-white/[.07] text-slate-200")}>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{title}</div>
        {sub && <div className={cx("truncate text-[11px]", active ? "text-[color:var(--on-tint)]/70" : "text-slate-500")}>{sub}</div>}
      </div>
      {badges}
      {active && <span className="size-2 rounded-full bg-violet-400 shrink-0" />}
    </button>
  );
}

/** Searchable, collapsible-by-provider model list. */
export function ModelBrowser({ data, value, onPick, includeAuto = true, includeCombos = true, autoFocus }: { data: ModelsResp | null; value: string; onPick: (ref: string, item?: ModelItem) => void; includeAuto?: boolean; includeCombos?: boolean; autoFocus?: boolean }) {
  const [q, setQ] = useState("");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) inp.current?.focus();
  }, [autoFocus]);
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; category: string; items: ModelItem[] }>();
    const ql = q.trim().toLowerCase();
    for (const it of data?.items || []) {
      if (ql && !`${it.name} ${it.modelId} ${it.providerName}`.toLowerCase().includes(ql)) continue;
      const g = m.get(it.providerId) || { name: it.providerName, category: it.category, items: [] };
      g.items.push(it);
      m.set(it.providerId, g);
    }
    return [...m.entries()];
  }, [data, q]);
  const ql = q.trim().toLowerCase();
  const combos = (data?.combos || []).filter((c) => !ql || c.name.toLowerCase().includes(ql));
  const showAuto = includeAuto && (!ql || "auto fallback chain".includes(ql));
  const pick = (ref: string) => onPick(ref, data?.items.find((i) => i.ref === ref));
  return (
    <div className="flex flex-col min-h-0">
      <div className="relative p-2 pb-1">
        <Search className="size-4 absolute left-5 top-1/2 -translate-y-[40%] text-slate-500" />
        <input ref={inp} className="input !pl-9" placeholder="Search models or providers…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="overflow-y-auto min-h-0 p-1.5 space-y-1">
        {showAuto && <Row mref="auto" active={value === "auto"} onPick={pick} title="Auto" sub="Fallback chain across your enabled providers" badges={<Zap className="size-3.5 text-amber-300" />} />}
        {includeCombos && combos.length > 0 && (
          <div>
            <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5"><Layers className="size-3" /> Combo models</div>
            {combos.map((c) => <Row key={c.ref} mref={c.ref} active={value === c.ref} onPick={pick} title={c.name} sub={`${c.count} models in chain`} />)}
          </div>
        )}
        {groups.map(([pid, g]) => {
          const isClosed = !ql && closed[pid];
          return (
            <div key={pid}>
              <button type="button" aria-expanded={!isClosed} onClick={() => setClosed({ ...closed, [pid]: !closed[pid] })} className="w-full flex items-center gap-1.5 px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:text-slate-300">
                <Chevron open={!isClosed} className="size-3" />
                {g.name}
                <span className="badge ml-1 normal-case">{g.items.length}</span>
                {g.category === "free-nokey" && <span className="badge badge-ok normal-case">free</span>}
              </button>
              {!isClosed &&
                g.items.map((it) => (
                  <Row key={it.ref} mref={it.ref} active={value === it.ref} onPick={pick} title={it.name} sub={it.modelId !== it.name ? it.modelId : undefined} badges={
                    <span className="flex gap-1 shrink-0">
                      {it.reasoning && <Brain className="size-3.5 text-fuchsia-300" aria-label="reasoning" />}
                      {it.vision && <Eye className="size-3.5 text-cyan-300" aria-label="vision" />}
                      {it.tools && <Wrench className="size-3.5 text-slate-500" aria-label="tools" />}
                    </span>
                  } />
                ))}
            </div>
          );
        })}
        {!groups.length && !combos.length && !showAuto && <div className="text-center text-xs text-slate-500 py-8">No models match. Enable providers/models in Providers.</div>}
        {!data?.items.length && !data?.combos.length && <div className="text-center text-xs text-slate-500 py-8 px-4">No enabled models for this mode yet.<br />Enable a provider and fetch its models.</div>}
      </div>
    </div>
  );
}

export function ModelPicker({ kind = "chat", value, onChange, className = "", dropUp = false, align = "left", includeAuto = true, includeCombos = true }: { kind?: "chat" | "image" | "video"; value: string; onChange: (ref: string, item?: ModelItem) => void; className?: string; dropUp?: boolean; align?: "left" | "right"; includeAuto?: boolean; includeCombos?: boolean }) {
  const { data, reload } = useModels(kind);
  const [open, setOpen] = useState(false);
  const mobile = useIsMobile(640);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    void reload(true);
    const f = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", f);
    return () => document.removeEventListener("mousedown", f);
  }, [open, reload]);
  const cur = data?.items.find((i) => i.ref === value);
  return (
    <div ref={box} className={cx("relative", className)}>
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} className="btn max-w-full h-9 pl-2.5 pr-2 gap-2 bg-white/[.06]">
        <Sparkles className="size-4 text-violet-300 shrink-0" />
        <span className="truncate text-[13px] max-w-[190px] sm:max-w-[260px]">{labelFor(data, value)}</span>
        {cur && <span className="hidden sm:inline text-[10px] text-slate-500 truncate max-w-[100px]">{cur.providerName}</span>}
        <Chevron open={open} className="size-3.5 text-slate-400" />
      </button>
      {open && (
        <>
          {mobile && <div className="fixed inset-0 z-[60] bg-black/70" onClick={() => setOpen(false)} />}
          <div className={cx("menu fade-up z-[65] flex flex-col", mobile ? "fixed inset-x-0 bottom-0 max-h-[78dvh] rounded-b-none safe-b" : cx("absolute w-[380px] max-h-[460px]", dropUp ? "bottom-full mb-2" : "top-full mt-2", align === "right" ? "right-0" : "left-0"))}>
            {mobile && <div className="mx-auto mt-2 mb-1 h-1 w-10 rounded-full bg-white/20" />}
            <ModelBrowser data={data} value={value} includeAuto={includeAuto} includeCombos={includeCombos} autoFocus={!mobile} onPick={(r, it) => { onChange(r, it); setOpen(false); }} />
          </div>
        </>
      )}
    </div>
  );
}
