"use client";
import { ArrowDown, ArrowUp, Check, Copy, Edit3, GripVertical, Layers, Network, Plus, Save, Trash2, X, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import { api, copyText, cx, toast, useApi } from "@/lib/client";
import type { Combo, Provider, Settings, Target } from "@/lib/types";
import { ModelBrowser, ModelPicker, useModels } from "../ModelPicker";
import { PageShell } from "../Shell";
import { Field, Modal, PageHeader, Spinner, Switch } from "../ui";

export function TargetEditor({ targets, onChange, providers }: { targets: Target[]; onChange: (t: Target[]) => void; providers: Provider[] }) {
  const [adding, setAdding] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const models = useModels("chat");
  const name = (t: Target) => {
    const p = providers.find((x) => x.id === t.providerId);
    return { p: p?.name || t.providerId, m: t.modelId, missing: !p };
  };
  const move = (i: number, d: number) => {
    const n = [...targets];
    const j = i + d;
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j], n[i]];
    onChange(n);
  };
  return (
    <div>
      <div className="space-y-1.5">
        {targets.map((t, i) => {
          const n = name(t);
          return (
            <div key={i} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag !== null && drag !== i) { const a = [...targets]; const [x] = a.splice(drag, 1); a.splice(i, 0, x); onChange(a); } setDrag(null); }} className={cx("flex items-center gap-2 p-2 pl-1.5 rounded-xl bg-white/[.04] ring-1 ring-white/[.06]", drag === i && "opacity-40")}>
              <GripVertical className="size-4 text-slate-600 cursor-grab shrink-0" />
              <span className="size-6 rounded-lg grid place-items-center text-[11px] font-bold bg-violet-500/25 text-violet-200 shrink-0">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[12.5px] truncate">{n.m}</div>
                <div className="text-[11px] text-slate-500">{n.p}{n.missing && <span className="text-rose-300"> · provider missing</span>}{i === 0 ? " · primary" : " · fallback"}</div>
              </div>
              <button className="btn btn-ghost btn-sm btn-icon" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp className="size-3.5" /></button>
              <button className="btn btn-ghost btn-sm btn-icon" onClick={() => move(i, 1)} disabled={i === targets.length - 1}><ArrowDown className="size-3.5" /></button>
              <button className="btn btn-ghost btn-sm btn-icon hover:text-rose-300" onClick={() => onChange(targets.filter((_, k) => k !== i))}><X className="size-3.5" /></button>
            </div>
          );
        })}
        {!targets.length && <div className="text-sm text-slate-500 text-center py-6 rounded-xl bg-white/[.025]">No models yet. Add models in the order you want them tried.</div>}
      </div>
      <button className="btn btn-sm mt-3" onClick={() => setAdding(true)}><Plus className="size-3.5" /> Add model</button>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add models to the chain" footer={<button className="btn btn-primary" onClick={() => setAdding(false)}>Done</button>}>
        <p className="text-xs text-slate-400 mb-2">Click models to append them. Only enabled models are listed.</p>
        <div className="max-h-[50dvh] flex flex-col card2">
          <ModelBrowser data={models.data} value="" includeAuto={false} includeCombos={false} autoFocus onPick={(_r, it) => { if (!it) return; if (targets.some((t) => t.providerId === it.providerId && t.modelId === it.modelId)) return toast("Already in the chain", "info"); onChange([...targets, { providerId: it.providerId, modelId: it.modelId }]); toast(`Added ${it.name}`); }} />
        </div>
      </Modal>
    </div>
  );
}

export default function Routing() {
  const providers = useApi<Provider[]>("/providers");
  const settings = useApi<Settings>("/settings");
  const combos = useApi<Combo[]>("/combos");
  const [chain, setChain] = useState<Target[] | null>(null);
  const [edit, setEdit] = useState<Partial<Combo> | null>(null);
  const [saving, setSaving] = useState(false);
  const cur = chain ?? settings.data?.chain ?? [];
  const provs = useMemo(() => providers.data || [], [providers.data]);

  const saveSettings = async (patch: Partial<Settings>) => {
    const s = await api<Settings>("/settings", { method: "PUT", body: patch });
    settings.setData(s);
    toast("Saved");
  };
  const saveCombo = async () => {
    if (!edit) return;
    setSaving(true);
    try {
      if (edit.id) await api(`/combos/${edit.id}`, { method: "PUT", body: edit });
      else await api("/combos", { method: "POST", body: edit });
      setEdit(null);
      toast("Combo saved");
      combos.reload(true);
    } catch (e) {
      toast(`The combo was not saved: ${(e as Error)?.message || e}`, "err");
    }
    setSaving(false);
  };
  return (
    <PageShell>
      <PageHeader title="Routing & combo models" sub="Automatic fallback chain and your own custom model IDs for other tools." icon={<Network className="size-5" />} />

      <div className="card p-5 mb-6">
        <div className="flex flex-wrap items-center gap-3 mb-1">
          <Zap className="size-5 text-amber-300" />
          <h2 className="font-semibold text-lg">Auto fallback chain</h2>
          <span className="badge badge-acc">model id: auto</span>
        </div>
        <p className="text-sm text-slate-400 mb-4">When a model fails (error, rate limit, timeout) Lumivane moves to the next one. Models marked <b>single attempt</b> are tried once. With an empty chain, one model per enabled provider is used.</p>
        <TargetEditor targets={cur} onChange={setChain} providers={provs} />
        <div className="flex flex-wrap items-end gap-4 mt-5">
          <Field label="Retries per model"><input className="input !w-24" type="number" min={0} max={5} value={settings.data?.retries ?? 1} onChange={(e) => settings.setData({ ...(settings.data as Settings), retries: Number(e.target.value) })} /></Field>
          <Field label="Default model (Playground & gateway fallback)"><ModelPicker value={settings.data?.defaultRef || "auto"} onChange={(r) => saveSettings({ defaultRef: r })} /></Field>
          <div className="flex-1" />
          <button className="btn btn-primary" onClick={() => saveSettings({ chain: cur, retries: settings.data?.retries ?? 1 }).then(() => setChain(null))}><Save className="size-4" /> Save chain</button>
        </div>
      </div>

      <div className="flex items-center gap-3 mb-3">
        <Layers className="size-5 text-violet-300" />
        <h2 className="font-semibold text-lg flex-1">Custom combo models</h2>
        <button className="btn btn-primary" onClick={() => setEdit({ name: "", description: "", targets: [], enabled: true })}><Plus className="size-4" /> New combo</button>
      </div>
      <p className="text-sm text-slate-400 mb-4">Create a model ID such as <code className="px-1.5 py-0.5 rounded bg-white/10">claude-opus-5-5</code> backed by an ordered list of models from any providers. Use that ID as the model in Claude Code, Cline, Codex or any OpenAI/Anthropic-compatible tool with your Lumivane API key.</p>
      <div className="grid lg:grid-cols-2 gap-4">
        {(combos.data || []).map((c) => (
          <div key={c.id} className={cx("card p-4", !c.enabled && "opacity-60")}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1">Model ID</div>
                <button onClick={() => copyText(c.name, "Model ID copied")} className="flex items-center gap-2 max-w-full group" title="Click to copy">
                  <span className="font-mono text-[15px] font-semibold text-violet-200 break-all text-left">{c.name}</span>
                  <Copy className="size-3.5 text-slate-500 group-hover:text-[color:var(--text)] shrink-0" />
                </button>
                {c.description && <div className="text-xs text-slate-400 mt-1">{c.description}</div>}
              </div>
              <Switch on={c.enabled} title="Chain enabled" onChange={async (v) => { await api(`/combos/${c.id}`, { method: "PUT", body: { enabled: v } }); combos.reload(true); }} />
            </div>
            <div className="flex flex-wrap gap-1.5 mt-3">
              {c.targets.map((t, i) => <span key={i} className="badge !h-auto py-1">{i + 1}. {t.modelId} <span className="text-slate-500">· {provs.find((p) => p.id === t.providerId)?.name || t.providerId}</span></span>)}
              {!c.targets.length && <span className="text-xs text-slate-500">No models</span>}
            </div>
            <div className="flex gap-2 mt-3">
              <button className="btn btn-sm" onClick={() => setEdit(c)}><Edit3 className="size-3.5" /> Edit</button>
              <button className="btn btn-sm btn-danger" onClick={async () => { if (window.confirm(`Delete combo ${c.name}?`)) { await api(`/combos/${c.id}`, { method: "DELETE" }); combos.reload(true); } }}><Trash2 className="size-3.5" /> Delete</button>
            </div>
          </div>
        ))}
        {combos.data && !combos.data.length && <div className="lg:col-span-2 text-center text-sm text-slate-500 py-10 card">No combos yet.</div>}
      </div>

      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit?.id ? "Edit combo model" : "New combo model"} footer={<><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={saving || !edit?.name || !edit?.targets?.length} onClick={saveCombo}>{saving ? <Spinner /> : <Check className="size-4" />} Save combo</button></>}>
        {edit && (
          <div className="space-y-4">
            <Field label="Custom model ID" hint="Letters, digits, . _ : - · This exact name is what other tools send as `model`.">
              <input className="input font-mono" value={edit.name || ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="claude-opus-5-5" />
            </Field>
            <Field label="Description"><input className="input" value={edit.description || ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} placeholder="Best coding chain" /></Field>
            <Field label="Models in order (first = primary, rest = fallbacks)"><TargetEditor targets={edit.targets || []} onChange={(t) => setEdit({ ...edit, targets: t })} providers={provs} /></Field>
          </div>
        )}
      </Modal>
    </PageShell>
  );
}
