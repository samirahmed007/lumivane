"use client";
import { Check, Download, GitBranch, Plus, Puzzle, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, cx, stashPrefill, toast, useApi } from "@/lib/client";
import type { Skill } from "@/lib/types";
import { PageShell } from "../Shell";
import { Field, Modal, PageHeader, Spinner, Switch, Tabs } from "../ui";

export default function Skills() {
  const { data, reload } = useApi<Skill[]>("/skills");
  const router = useRouter();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [view, setView] = useState<Skill | null>(null);
  const [edit, setEdit] = useState<Partial<Skill> | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const cats = useMemo(() => ["All", ...new Set((data || []).map((s) => s.category))], [data]);
  const count = (c: string) => (data || []).filter((s) => s.category === c).length;
  const list = (data || []).filter((s) => (cat === "All" || s.category === cat) && (!q || `${s.name} ${s.title} ${s.description}`.toLowerCase().includes(q.toLowerCase())));
  const imp = async () => {
    setBusy(true);
    try {
      const r = await api<Skill[]>("/skills/import", { method: "POST", body: { url } });
      toast(`Imported ${r.length} skill(s): ${r.map((s) => "/" + s.name).join(", ")}`);
      setUrl("");
      reload(true);
    } catch (e) {
      toast(`The skills were not imported: ${(e as Error)?.message || e}`, "err");
    }
    setBusy(false);
  };
  const save = async () => {
    if (!edit) return;
    if (edit.id) await api(`/skills/${edit.id}`, { method: "PUT", body: edit });
    else await api("/skills", { method: "POST", body: edit });
    setEdit(null);
    reload(true);
  };
  return (
    <PageShell>
      <PageHeader title="Agent skills" sub="Reusable instruction packs adapted from Claude Code & Z.AI style workflows. Invoke with /name in the Playground, or let the agent load them on demand." icon={<Puzzle className="size-5" />}>
        <button className="btn btn-primary" onClick={() => setEdit({ name: "", title: "", description: "", instructions: "", category: "Custom" })}><Plus className="size-4" /> New skill</button>
      </PageHeader>
      <div className="card p-4 mb-5">
        <div className="flex items-center gap-2 mb-2 text-sm font-semibold"><GitBranch className="size-4" /> Import from GitHub</div>
        <div className="flex gap-2">
          <input className="input font-mono text-xs" placeholder="https://github.com/JuliusBrussee/caveman.git  (repo, folder, or raw SKILL.md URL)" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && url && imp()} />
          <button className="btn btn-primary" disabled={!url || busy} onClick={imp}>{busy ? <Spinner /> : <Download className="size-4" />} Import</button>
        </div>
        <div className="text-[11px] text-slate-500 mt-1.5">Finds every <code>SKILL.md</code> (or <code>commands/*.md</code>) in the repository and registers each as a slash command. Imported skills are yours: a name that is already taken gets a numeric suffix, so nothing you added is ever replaced.</div>
      </div>
      <div className="flex flex-wrap gap-3 mb-4">
        <div className="relative flex-1 min-w-[200px]"><Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className="input !pl-9" placeholder="Search skills" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="max-w-full overflow-x-auto">
          <Tabs className="[&>button]:px-3" tabs={cats.map((c) => ({ id: c, label: <>{c}<span className="ml-1.5 text-[11px] font-normal opacity-60">{c === "All" ? (data || []).length : count(c)}</span></> }))} value={cat} onChange={setCat} />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {list.map((s) => (
          <div key={s.id} className={cx("card p-4 flex flex-col", !s.enabled && "opacity-60")}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-mono text-sm font-semibold text-violet-200">/{s.name}</div>
                <div className="text-[13px] font-medium mt-0.5">{s.title}</div>
              </div>
              <Switch on={s.enabled} title={`${s.enabled ? "Disable" : "Enable"} /${s.name}`} onChange={async (v) => { await api(`/skills/${s.id}`, { method: "PUT", body: { enabled: v } }); reload(true); }} />
            </div>
            <p className="text-xs text-slate-400 mt-2 flex-1 line-clamp-3">{s.description}</p>
            <div className="flex items-center gap-1.5 mt-3">
              <span className="badge">{s.category}</span>
              <span className={cx("badge", s.source === "github" && "badge-cy", s.source === "custom" && "badge-acc")}>{s.source}</span>
              <div className="flex-1" />
              <button className="btn btn-sm" onClick={() => { stashPrefill(`/${s.name} `); router.push("/playground"); }}>Use in Playground</button>
              <button className="btn btn-sm" onClick={() => setView(s)}>View</button>
              {s.source !== "builtin" && <button className="btn btn-sm btn-danger btn-icon" title="Delete skill" aria-label={`Delete /${s.name}`} onClick={async () => { await api(`/skills/${s.id}`, { method: "DELETE" }); toast(`Deleted /${s.name}`); reload(true); }}><Trash2 className="size-3.5" /></button>}
            </div>
          </div>
        ))}
      </div>
      <Modal open={!!view} onClose={() => setView(null)} wide title={view ? `/${view.name} — ${view.title}` : ""} footer={view && view.source !== "builtin" ? <button className="btn" onClick={() => { setEdit(view); setView(null); }}>Edit</button> : undefined}>
        <pre className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-300 font-sans">{view?.instructions}</pre>
        {view?.sourceUrl && <div className="text-xs text-slate-500 mt-3">Source: {view.sourceUrl}</div>}
      </Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit?.id ? "Edit skill" : "New skill"} footer={<><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={!edit?.name || !edit?.instructions} onClick={save}><Check className="size-4" /> Save</button></>}>
        {edit && (
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Slash name"><input className="input font-mono" value={edit.name || ""} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="my-skill" /></Field>
              <Field label="Title"><input className="input" value={edit.title || ""} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
            </div>
            <Field label="Description (shown to the agent in the skill catalog)"><input className="input" value={edit.description || ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label="Instructions (Markdown)"><textarea className="input min-h-[220px] font-mono text-xs" value={edit.instructions || ""} onChange={(e) => setEdit({ ...edit, instructions: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
    </PageShell>
  );
}
