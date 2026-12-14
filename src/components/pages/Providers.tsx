"use client";
import { Boxes, Brain, Check, Copy, Download, Eye, EyeOff, FlaskConical, Globe, Image as ImageIcon, KeyRound, Loader2, MessageSquare, Plus, RefreshCw, Search, Star, Trash2, Video, Wand2, Wrench, X, Zap, ExternalLink } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, copyText, cx, toast, useApi, useIsMobile, useLocal, useResize } from "@/lib/client";
import type { ModelInfo, Provider, ProviderCategory } from "@/lib/types";
import { Chevron, Field, LoadError, Modal, PanelButton, Spinner, Switch, Tabs } from "../ui";

/* ───────────────────────── catalogue categories ───────────────────────── */
const CATS: { id: ProviderCategory; label: string; hint: string; dot: string }[] = [
  { id: "free-nokey", label: "Free · no key", hint: "Ready to use", dot: "bg-emerald-400" },
  { id: "free-key", label: "Free · key", hint: "Free tier, sign-up needed", dot: "bg-cyan-400" },
  { id: "paid", label: "Paid", hint: "Usage-based billing", dot: "bg-amber-400" },
  { id: "local", label: "Local", hint: "Runs on your machine", dot: "bg-slate-400" },
  { id: "custom", label: "Custom", hint: "Added by you", dot: "bg-violet-400" },
];

const catBadge = (c: string) => (c === "free-nokey" ? <span className="badge badge-ok">free · no key</span> : c === "free-key" ? <span className="badge badge-cy">free tier · key</span> : c === "paid" ? <span className="badge badge-warn">api key</span> : c === "local" ? <span className="badge">local</span> : <span className="badge badge-acc">custom</span>);
const kindIcon = (k: string) => (k === "image" ? <ImageIcon className="size-3" /> : k === "video" ? <Video className="size-3" /> : k === "chat" ? <MessageSquare className="size-3" /> : null);

function parseJson(s: string | undefined | null, what: string): Record<string, unknown> | undefined {
  if (!s || !s.trim()) return undefined;
  try {
    return JSON.parse(s);
  } catch {
    toast(`${what}: invalid JSON`, "err");
    throw new Error("invalid json");
  }
}

/** Select-all checkbox with a proper indeterminate state. */
function SelectAll({ checked, some, onChange, label }: { checked: boolean; some: boolean; onChange: (on: boolean) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some && !checked;
  }, [some, checked]);
  return (
    <label className="flex items-center gap-2 text-[12px] text-slate-300 cursor-pointer select-none whitespace-nowrap">
      <input ref={ref} type="checkbox" className="chk" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Collapsible section with the shared chevron. */
function Section({ title, sub, open, onToggle, children }: { title: string; sub?: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="card p-4 sm:p-5">
      <button type="button" className="w-full flex items-center gap-2 text-left" aria-expanded={open} onClick={onToggle}>
        <Chevron open={open} className="size-3.5 text-slate-500" />
        <span className="text-[12px] font-semibold uppercase tracking-wider text-slate-300">{title}</span>
        {sub && <span className="text-[11.5px] text-slate-500 truncate">· {sub}</span>}
      </button>
      {open && <div className="mt-4">{children}</div>}
    </div>
  );
}

/* ───────────────────────── model management ───────────────────────── */
function ModelsPanel({ p, reload }: { p: Provider; reload: () => void }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(80);
  const [testing, setTesting] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => p.models.filter((m) => (kind === "all" || m.kinds.includes(kind as never)) && (!q || `${m.id} ${m.name || ""}`.toLowerCase().includes(q.toLowerCase()))), [p.models, q, kind]);
  const ids = list.map((m) => m.id);
  const allSel = ids.length > 0 && ids.every((id) => sel.has(id));
  const someSel = ids.some((id) => sel.has(id));
  const selectAll = (on: boolean) =>
    setSel((s) => {
      const n = new Set(s);
      ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
      return n;
    });
  const bulk = async (action: string, which?: string[]) => {
    const target = which ?? [...sel];
    if (!target.length) return;
    setBusy(true);
    try {
      await api(`/providers/${p.id}/models-bulk`, { method: "POST", body: { ids: target, action } });
      if (action === "delete") setSel(new Set());
      reload();
    } finally {
      setBusy(false);
    }
  };
  const patch = async (id: string, pt: Partial<ModelInfo>) => {
    await api(`/providers/${p.id}/models`, { method: "PUT", body: { id, patch: pt } });
    reload();
  };
  const test = async (id: string) => {
    setTesting((s) => new Set(s).add(id));
    try {
      await api(`/providers/${p.id}/test-model`, { method: "POST", body: { modelId: id } });
      setOpen(id);
      reload();
    } finally {
      setTesting((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  };
  const counts = (k: string) => (k === "all" ? p.models.length : p.models.filter((m) => m.kinds.includes(k as never)).length);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input className="input !pl-9" placeholder={`Search ${p.models.length} models…`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search models" />
        </div>
        <Tabs value={kind} onChange={setKind} tabs={["all", "chat", "image", "video"].map((k) => ({ id: k, label: `${k === "all" ? "All" : k[0].toUpperCase() + k.slice(1)} ${counts(k)}` }))} />
      </div>

      {/* selection options sit on top of the model list */}
      <div className="flex flex-wrap items-center gap-2 mt-3 p-2 rounded-xl bg-[var(--inset)]">
        <SelectAll checked={allSel} some={someSel} onChange={selectAll} label={`Select all (${list.length})`} />
        <span className="text-[11px] text-slate-500 tabular-nums">{sel.size ? `${sel.size} selected` : "Select models to change them together"}</span>
        <div className="flex-1" />
        <button type="button" className="btn btn-sm btn-ok" disabled={!sel.size || busy} onClick={() => bulk("enable")}><Check className="size-3.5" /> Enable</button>
        <button type="button" className="btn btn-sm" disabled={!sel.size || busy} onClick={() => bulk("disable")}><X className="size-3.5" /> Disable</button>
        <button type="button" className="btn btn-sm" disabled={!sel.size || busy} onClick={() => bulk("single-on")} title="Selected models are tried once (no retry) in fallback chains"><Zap className="size-3.5" /> Single attempt on</button>
        <button type="button" className="btn btn-sm" disabled={!sel.size || busy} onClick={() => bulk("single-off")} title="Selected models may be retried in fallback chains">Single attempt off</button>
        <button type="button" className="btn btn-sm btn-danger" disabled={!sel.size || busy} onClick={() => window.confirm(`Remove ${sel.size} model(s) from the list?`) && bulk("delete")}><Trash2 className="size-3.5" /> Remove</button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-2 mb-2">
        <span className="text-[11px] text-slate-500">All {list.length} shown:</span>
        <button type="button" className="btn btn-sm" disabled={busy || !list.length} onClick={() => bulk("enable", ids)}><Check className="size-3.5" /> Enable</button>
        <button type="button" className="btn btn-sm" disabled={busy || !list.length} onClick={() => bulk("disable", ids)}><X className="size-3.5" /> Disable</button>
        <div className="flex-1" />
        <input className="input !h-8 !text-xs !w-56 max-w-full font-mono" placeholder="Add a model id manually" value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => e.key === "Enter" && custom.trim() && (async () => { await api(`/providers/${p.id}/models`, { method: "POST", body: { id: custom.trim() } }); setCustom(""); reload(); })()} aria-label="Add a model manually" />
        <button type="button" className="btn btn-sm btn-primary" disabled={!custom.trim()} onClick={async () => { await api(`/providers/${p.id}/models`, { method: "POST", body: { id: custom.trim() } }); setCustom(""); reload(); }}><Plus className="size-3.5" /> Add</button>
      </div>

      <div className="card2 divide-y divide-white/[.05] overflow-hidden">
        {list.slice(0, limit).map((m) => {
          const t = m.tested;
          const isDefault = p.defaultModel === m.id;
          return (
            <div key={m.id} className={cx("px-3 py-2.5", !m.enabled && "opacity-60")}>
              <div className="flex items-center gap-3">
                <input type="checkbox" className="chk shrink-0" checked={sel.has(m.id)} aria-label={`Select model ${m.id}`} onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(m.id); else n.delete(m.id); return n; })} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[12.5px] truncate max-w-full">{m.id}</span>
                    <button type="button" className="btn btn-sm btn-ghost btn-icon !h-5 !w-5" title={`Copy the model id “${m.id}”`} aria-label={`Copy the model id ${m.id}`} onClick={async () => { await copyText(m.id, "The model id was copied"); toast("Copied: " + m.id); }}>
                      <Copy className="size-3" />
                    </button>
                    {isDefault && <span className="badge badge-acc"><Star className="size-3" /> default</span>}
                    {m.kinds.map((k) => <span key={k} className="badge">{kindIcon(k)}{k}</span>)}
                    {m.reasoning && <span className="badge" title="reasoning"><Brain className="size-3" /></span>}
                    {m.vision && <span className="badge" title="vision"><Eye className="size-3" /></span>}
                    {m.tools && <span className="badge" title="tools"><Wrench className="size-3" /></span>}
                    {m.singleAttempt && <span className="badge badge-warn"><Zap className="size-3" /> single</span>}
                    {t && (t.error ? (
                      <button type="button" className="badge badge-err cursor-pointer" title="Show test result" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>test failed</button>
                    ) : (
                      <button type="button" className="badge badge-ok cursor-pointer" title="Show test result" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>✓ tested{t.latency ? ` · ${t.latency}ms` : ""}</button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button type="button" className="btn btn-sm btn-ghost btn-icon" title={isDefault ? "This is the provider default" : "Set as provider default"} aria-label={isDefault ? "Provider default model" : `Set ${m.id} as provider default`} aria-pressed={isDefault} onClick={async () => { await api(`/providers/${p.id}`, { method: "PUT", body: { defaultModel: m.id } }); reload(); }}>
                    <Star className={cx("size-3.5", isDefault && "fill-violet-300 text-violet-300")} />
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => test(m.id)} disabled={testing.has(m.id)} title="Test capabilities">{testing.has(m.id) ? <Spinner className="size-3.5" /> : <FlaskConical className="size-3.5" />}<span className="hidden sm:inline">Test</span></button>
                  <Switch on={m.enabled} title={`${m.enabled ? "Disable" : "Enable"} model ${m.id}`} onChange={(v) => patch(m.id, { enabled: v })} />
                </div>
              </div>
              {open === m.id && t && (
                <div className="mt-2 ml-8 p-3 rounded-xl bg-[var(--inset)] text-xs space-y-2 fade-up">
                  <div className="flex flex-wrap gap-2">
                    {([["Chat", t.chat], ["Streaming", t.stream], ["Tool calling", t.tools], ["Vision", t.vision], ["Reasoning", t.reasoning]] as [string, boolean | undefined][]).map(([n, v]) => v !== undefined && <span key={n} className={cx("badge", v ? "badge-ok" : "badge-err")}>{v ? "✓" : "✗"} {n}</span>)}
                    {t.latency ? <span className="badge">{t.latency} ms</span> : null}
                  </div>
                  {t.error && <div className="text-rose-300 whitespace-pre-wrap break-words">{t.error}</div>}
                  {t.note && <div className="text-slate-500">{t.note}</div>}
                  <div className="flex flex-wrap gap-3 items-center pt-1">
                    <label className="flex items-center gap-2">Context window <input className="input !h-7 !w-28 !text-xs" type="number" defaultValue={m.contextWindow || ""} placeholder="auto" onBlur={(e) => patch(m.id, { contextWindow: Number(e.target.value) || undefined })} /></label>
                    <label className="flex items-center gap-2">Max output <input className="input !h-7 !w-24 !text-xs" type="number" defaultValue={m.maxOutput || ""} onBlur={(e) => patch(m.id, { maxOutput: Number(e.target.value) || undefined })} /></label>
                    <label className="flex items-center gap-2">Single attempt <Switch on={!!m.singleAttempt} title="Single attempt" onChange={(v) => patch(m.id, { singleAttempt: v })} /></label>
                    <select className="input !h-7 !w-28 !text-xs" aria-label="Model kind" value={m.kinds[0]} onChange={(e) => patch(m.id, { kinds: [e.target.value as never] })}>{["chat", "image", "video", "embedding", "audio"].map((k) => <option key={k}>{k}</option>)}</select>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {list.length === 0 && <div className="p-8 text-center text-sm text-slate-500">{p.models.length ? "No models match the filter." : "No models yet — click “Fetch models” or add one manually."}</div>}
        {list.length > limit && <button type="button" className="w-full py-2.5 text-xs text-slate-400 hover:text-[color:var(--text)] hover:bg-white/[.04]" onClick={() => setLimit(limit + 100)}>Show more ({list.length - limit} hidden)</button>}
      </div>
    </div>
  );
}

/* ───────────────────────── connection form ───────────────────────── */
function ProviderForm({ d, set, isNew, storedKey }: { d: Record<string, string>; set: (k: string, v: string) => void; isNew?: boolean; storedKey?: string }) {
  const [show, setShow] = useState(false);
  const [adv, setAdv] = useState(false);
  const I = (k: string, ph = "") => <input className="input" value={d[k] ?? ""} placeholder={ph} onChange={(e) => set(k, e.target.value)} />;
  // "keep" = the stored key stays, "set" = a new key replaces it, "clear" = the
  // stored key is removed when the form is saved.
  const mode = d.apiKeyMode || (storedKey ? "keep" : "none");
  const setMode = (m: string) => set("apiKeyMode", m);
  const masked = storedKey ? `${storedKey.slice(0, 3)}${"•".repeat(Math.max(4, Math.min(12, storedKey.length - 3)))}${storedKey.slice(-3)}` : "";
  return (
    <div className="space-y-6">
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Name"><input className="input" value={d.name ?? ""} onChange={(e) => set("name", e.target.value)} placeholder="My provider" /></Field>
        <Field label="Base URL"><input className="input font-mono text-xs" value={d.baseUrl ?? ""} onChange={(e) => set("baseUrl", e.target.value)} placeholder="https://api.example.com/v1" /></Field>
        <Field label="API key" hint={isNew ? "Leave empty for providers that need no key." : undefined} className="sm:col-span-2">
          <div className="flex gap-2">
            <input
              className="input font-mono text-xs"
              /* The masked key is written as text (so it can be read), a key
                 that is being typed is hidden like a password. */
              type={show || (mode === "keep" && !!storedKey) ? "text" : "password"}
              autoComplete="off"
              /* The stored key stays IN the field — masked, or in the clear
                 when it is revealed. Typing replaces it. */
              value={mode === "keep" && storedKey ? (show ? storedKey : masked) : (d.apiKey ?? "")}
              disabled={mode === "clear"}
              onChange={(e) => {
                set("apiKey", e.target.value);
                setMode(e.target.value ? "set" : storedKey ? "keep" : "none");
              }}
              placeholder={isNew ? "sk-…" : storedKey ? "A key is stored — type to replace it" : "sk-…"}
            />
            <button type="button" className="btn btn-icon" onClick={() => setShow(!show)} title={show ? "Hide key" : "Reveal key"} aria-label={show ? "Hide key" : "Reveal key"} aria-pressed={show}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
          </div>
          {!isNew && storedKey && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px]">
              {mode === "keep" && (
                <>
                  <span className="badge badge-ok">stored</span>
                  <span className="text-slate-500">the key is in the field — it is kept as it is until you change it</span>
                  <button type="button" className="btn btn-sm" onClick={() => setShow(!show)}>
                    {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}{show ? "Hide key" : "Reveal key"}
                  </button>
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => { set("apiKey", ""); setMode("clear"); }}>Remove key</button>
                </>
              )}
              {mode === "set" && (
                <>
                  <span className="badge badge-warn">new key</span>
                  <span className="text-slate-400">replaces the stored key when you save</span>
                  <button type="button" className="btn btn-sm" onClick={() => { set("apiKey", ""); setMode("keep"); }}>Undo</button>
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => { set("apiKey", ""); setMode("clear"); }}>Remove key</button>
                </>
              )}
              {mode === "clear" && (
                <>
                  <span className="badge badge-err">removed</span>
                  <span className="text-slate-400">the stored key is deleted when you save</span>
                  <button type="button" className="btn btn-sm" onClick={() => setMode("keep")}>Undo</button>
                </>
              )}
            </div>
          )}
        </Field>
        <Field label="Description" className="sm:col-span-2">{I("description", "What is this provider?")}</Field>
      </div>

      <div>
        <div className="lbl">Endpoints</div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Chat endpoint">{I("ep_chat", "/chat/completions")}</Field>
          <Field label="Models endpoint">{I("ep_models", "/models")}</Field>
          <Field label="Image endpoint">{I("ep_image", "/images/generations")}</Field>
          <Field label="Image edit endpoint">{I("ep_imageEdit", "/images/edits")}</Field>
          <Field label="Video endpoint">{I("ep_video", "/videos")}</Field>
          <Field label="Video status endpoint" hint="Use {id} as the job id placeholder">{I("ep_videoStatus", "/videos/{id}")}</Field>
        </div>
      </div>

      <div>
        <button type="button" className="flex items-center gap-1.5 text-[12px] font-medium text-slate-300 hover:text-[color:var(--text)]" aria-expanded={adv} onClick={() => setAdv(!adv)}>
          <Chevron open={adv} className="size-3.5" /> Advanced — authentication, API styles, extra headers &amp; body
        </button>
        {adv && (
          <div className="grid sm:grid-cols-2 gap-4 mt-4 fade-up">
            <Field label="Auth header name" hint="Default: Authorization">{I("authHeader", "Authorization")}</Field>
            <Field label="Auth prefix" hint="Default: “Bearer ” (use “” for raw keys like x-api-key)">{I("authPrefix", "Bearer ")}</Field>
            <Field label="Key in the URL" hint="The parameter that carries the key — leave empty when the key goes into a header">{I("authQuery", "api_key")}</Field>
            <Field label="Image API style"><select className="input" value={d.imageKind ?? ""} onChange={(e) => set("imageKind", e.target.value)}><option value="">OpenAI-compatible (default)</option><option value="openai">openai</option><option value="pollinations">pollinations</option><option value="fal">fal.ai</option></select></Field>
            <Field label="Video API style"><select className="input" value={d.videoKind ?? ""} onChange={(e) => set("videoKind", e.target.value)}><option value="">generic async job (default)</option><option value="openai">openai (Sora)</option><option value="fal">fal.ai queue</option><option value="generic">generic</option></select></Field>
            <Field label="Extra headers (JSON)" className="sm:col-span-2"><textarea className="input font-mono text-xs min-h-[70px]" value={d.headers ?? ""} onChange={(e) => set("headers", e.target.value)} placeholder='{"X-Title":"Lumivane"}' /></Field>
            <Field label="Extra request body (JSON, merged into every chat call)" className="sm:col-span-2"><textarea className="input font-mono text-xs min-h-[70px]" value={d.extraBody ?? ""} onChange={(e) => set("extraBody", e.target.value)} placeholder='{"temperature":0.7}' /></Field>
          </div>
        )}
      </div>
    </div>
  );
}

const toDraft = (p: Provider): Record<string, string> => ({
  name: p.name, baseUrl: p.baseUrl, description: p.description || "",
  apiKey: "", apiKeyMode: p.apiKey ? "keep" : "none",
  ep_chat: p.endpoints.chat || "", ep_models: p.endpoints.models || "", ep_image: p.endpoints.image || "", ep_imageEdit: p.endpoints.imageEdit || "", ep_video: p.endpoints.video || "", ep_videoStatus: p.endpoints.videoStatus || "",
  imageKind: p.imageKind || "", videoKind: p.videoKind || "", authHeader: p.authHeader || "", authPrefix: p.authPrefix ?? "", authQuery: p.authQuery || "",
  headers: p.headers ? JSON.stringify(p.headers) : "", extraBody: p.extraBody ? JSON.stringify(p.extraBody) : "",
});
/**
 * The request body of the connection form.
 * Only the fields the user really changed are sent, so saving never clears
 * something that was configured before. The API key is only sent when it was
 * replaced or removed on purpose.
 */
const fromDraft = (d: Record<string, string>) => {
  const mode = d.apiKeyMode || "none";
  const apiKey = mode === "set" ? d.apiKey : mode === "clear" ? "" : undefined;
  return {
    name: d.name, baseUrl: d.baseUrl, description: d.description,
    ...(apiKey !== undefined ? { apiKey } : {}),
    endpoints: { chat: d.ep_chat || "/chat/completions", models: d.ep_models || "", image: d.ep_image || "", imageEdit: d.ep_imageEdit || "", video: d.ep_video || "", videoStatus: d.ep_videoStatus || "" },
    imageKind: d.imageKind || "", videoKind: d.videoKind || "", authHeader: d.authHeader || "", authPrefix: d.authPrefix ?? "", authQuery: d.authQuery || "",
    headers: parseJson(d.headers, "Headers"), extraBody: parseJson(d.extraBody, "Extra body"),
  };
};

/** An unsaved connection form, kept per provider while the user switches between providers. */
type Drafts = Record<string, { base: Record<string, string>; d: Record<string, string> }>;

/* ───────────────────────── provider configuration page ───────────────────────── */
function ProviderDetail({ p, reload, drafts, setDrafts, onDeleted }: { p: Provider; reload: () => void; drafts: Drafts; setDrafts: React.Dispatch<React.SetStateAction<Drafts>>; onDeleted: () => void }) {
  const base = useMemo(() => toDraft(p), [p]);
  const kept = drafts[p.id];
  // a stored draft is only valid against the provider state it was edited from
  const d = kept && JSON.stringify(kept.base) === JSON.stringify(base) ? kept.d : base;
  const dirty = JSON.stringify(d) !== JSON.stringify(base);
  const set = (k: string, v: string) => setDrafts((x) => ({ ...x, [p.id]: { base, d: { ...(x[p.id] && JSON.stringify(x[p.id].base) === JSON.stringify(base) ? x[p.id].d : base), [k]: v } } }));
  const patchDraft = (extra: Record<string, string>) => setDrafts((x) => ({ ...x, [p.id]: { base, d: { ...(x[p.id] && JSON.stringify(x[p.id].base) === JSON.stringify(base) ? x[p.id].d : base), ...extra } } }));
  const [busy, setBusy] = useState("");
  const [connOpen, setConnOpen] = useState(true);
  const [modelsOpen, setModelsOpen] = useState(true);
  const needsKey = p.requiresKey && !p.apiKey;
  const run = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    try {
      await fn();
    } catch (e) {
      // A failure must be visible — otherwise a button looks broken.
      toast(`${name === "save" ? "Saving" : name === "fetch" ? "Fetching the models" : name === "detect" ? "Detecting the endpoints" : name}: ${(e as Error)?.message || e}`, "err");
    }
    setBusy("");
  };
  const discard = () => setDrafts((x) => ({ ...x, [p.id]: { base, d: base } }));
  const save = () => run("save", async () => {
    await api(`/providers/${p.id}`, { method: "PUT", body: fromDraft(d) });
    discard();
    toast("Provider saved");
    reload();
  });
  const fetchModels = () => run("fetch", async () => {
    if (dirty) await api(`/providers/${p.id}`, { method: "PUT", body: fromDraft(d) });
    const r = await api<Provider>(`/providers/${p.id}/fetch-models`, { method: "POST" });
    discard();
    toast(`Fetched ${r.models.length} models`);
    reload();
  });
  const detect = () => run("detect", async () => {
    await api(`/providers/${p.id}`, { method: "PUT", body: fromDraft(d) });
    const r = await api<{ endpoints: Provider["endpoints"]; findings: string[] }>(`/providers/${p.id}/detect`, { method: "POST" });
    toast(r.findings.join(" · ") || "Endpoints detected", "info");
    reload();
    patchDraft({ ep_chat: r.endpoints.chat || "", ep_models: r.endpoints.models || "", ep_image: r.endpoints.image || "", ep_imageEdit: r.endpoints.imageEdit || "", ep_video: r.endpoints.video || "", ep_videoStatus: r.endpoints.videoStatus || "" });
  });
  const enabledCount = p.models.filter((m) => m.enabled).length;
  const kinds = [...new Set(p.models.flatMap((m) => m.kinds))];
  return (
    <div className="space-y-4 fade-up">
      <div className="card p-4 sm:p-5">
        <div className="flex items-start gap-3.5">
          <div className="size-12 rounded-2xl grid place-items-center font-semibold text-lg bg-gradient-to-br from-violet-500/35 to-cyan-400/20 text-violet-100 shrink-0 ring-1 ring-white/10">{p.name[0]}</div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[17px] font-semibold tracking-tight">{p.name}</h2>
              {catBadge(p.category)}
              {needsKey && <span className="badge badge-err"><KeyRound className="size-3" /> key required</span>}
              {p.singleAttempt && <span className="badge badge-warn"><Zap className="size-3" /> single attempt</span>}
              {p.builtin && <span className="badge"><Boxes className="size-3" /> built-in</span>}
            </div>
            <div className="text-[12.5px] text-slate-400 mt-1">{p.description || "No description"}</div>
            <div className="text-[11.5px] text-slate-500 font-mono truncate mt-1">{p.baseUrl}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] text-slate-500 hidden sm:inline">{enabledCount}/{p.models.length} models on</span>
            <Switch on={p.enabled} title={`${p.enabled ? "Disable" : "Enable"} ${p.name}`} onChange={async (v) => { await api(`/providers/${p.id}`, { method: "PUT", body: { enabled: v } }); reload(); }} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <button type="button" className={cx("btn btn-sm", dirty ? "btn-primary" : "btn-ghost")} disabled={!!busy} onClick={save}>{busy === "save" ? <Spinner className="size-3.5" /> : <Check className="size-3.5" />} Save{dirty ? " changes" : "d"}</button>
          {dirty && <button type="button" className="btn btn-sm btn-ghost" disabled={!!busy} onClick={discard}>Discard</button>}
          <button type="button" className="btn btn-sm" disabled={!!busy} onClick={fetchModels}>{busy === "fetch" ? <Spinner className="size-3.5" /> : <Download className="size-3.5" />} Fetch models</button>
          <button type="button" className="btn btn-sm" disabled={!!busy} onClick={detect}>{busy === "detect" ? <Spinner className="size-3.5" /> : <Wand2 className="size-3.5" />} Auto-detect endpoints</button>
          <span className="flex items-center gap-2 px-2.5 h-[1.9rem] rounded-[.65rem] bg-[var(--surface)] text-[12px] whitespace-nowrap"><Zap className="size-3.5 text-amber-300" /> Single attempt <Switch on={!!p.singleAttempt} title="Single attempt" onChange={async (v) => { await api(`/providers/${p.id}`, { method: "PUT", body: { singleAttempt: v } }); reload(); }} /></span>
          {p.keyUrl && <a className="btn btn-sm" href={p.keyUrl} target="_blank" rel="noreferrer"><KeyRound className="size-3.5" /> Get key <ExternalLink className="size-3" /></a>}
          {p.docsUrl && <a className="btn btn-sm" href={p.docsUrl} target="_blank" rel="noreferrer"><Globe className="size-3.5" /> Docs</a>}
          {!p.builtin && <button type="button" className="btn btn-sm btn-danger ml-auto" onClick={async () => { if (window.confirm(`Delete ${p.name}?`)) { await api(`/providers/${p.id}`, { method: "DELETE" }); onDeleted(); reload(); } }}><Trash2 className="size-3.5" /> Delete</button>}
        </div>
        {dirty && <div className="mt-3 text-[11.5px] text-amber-300 flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-amber-300 shrink-0" /> Unsaved connection changes — press “Save changes” to apply them.</div>}
        {!dirty && (p.authHeader || p.authQuery) && (
          <div className="mt-3 text-[11.5px] text-slate-500">
            The key is sent as <span className="font-mono text-slate-300">{p.authQuery ? `?${p.authQuery}=` : `${p.authHeader}${p.authPrefix ? ` ${p.authPrefix.trim()} …` : " …"}`}</span> — found automatically.
          </div>
        )}
        {p.notes && <div className="text-xs text-slate-500 mt-3">{p.notes}</div>}
      </div>

      <Section title="Connection" sub="base URL, API key and endpoints" open={connOpen} onToggle={() => setConnOpen(!connOpen)}>
        {needsKey && (
          <div className="mb-4 p-3 rounded-xl bg-amber-400/10 text-amber-200 text-[12.5px] flex items-start gap-2">
            <KeyRound className="size-4 shrink-0 mt-0.5" />
            <span>This provider needs an API key before it can answer requests.{p.keyUrl && <> <a className="underline font-medium" href={p.keyUrl} target="_blank" rel="noreferrer">Get a key</a>, paste it below and save.</>}</span>
          </div>
        )}
        <ProviderForm d={d} set={set} storedKey={p.apiKey} />
      </Section>

      <Section title="Models" sub={`${p.models.length} models · ${enabledCount} enabled · search, test and manage them`} open={modelsOpen} onToggle={() => setModelsOpen(!modelsOpen)}>
        <ModelsPanel p={p} reload={reload} />
      </Section>

      <div className="flex flex-wrap gap-2 text-[11px] text-slate-500">
        <span className="badge">kinds: {kinds.length ? kinds.join(" · ") : "none yet"}</span>
        {p.modelsFetchedAt && <span className="badge">model list refreshed {new Date(p.modelsFetchedAt).toLocaleString()}</span>}
      </div>
    </div>
  );
}

/* ───────────────────────── left sidebar: provider list ───────────────────────── */
function ProviderRow({ p, active, checked, onPick, onCheck, onToggle }: { p: Provider; active: boolean; checked: boolean; onPick: () => void; onCheck: (on: boolean) => void; onToggle: (v: boolean) => void }) {
  const on = p.models.filter((m) => m.enabled).length;
  return (
    <div onClick={onPick} className={cx("group relative flex items-center gap-2.5 pl-2 pr-1.5 py-2 rounded-xl cursor-pointer transition", active ? "bg-violet-500/15" : "hover:bg-white/[.05]")}>
      {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-gradient-to-b from-violet-400 to-cyan-300" />}
      <input type="checkbox" className="chk shrink-0" checked={checked} aria-label={`Select ${p.name}`} onClick={(e) => e.stopPropagation()} onChange={(e) => onCheck(e.target.checked)} />
      <span className="size-8 rounded-[10px] grid place-items-center font-semibold text-[12.5px] bg-gradient-to-br from-violet-500/35 to-cyan-400/25 text-violet-100 ring-1 ring-white/10 shrink-0">{p.name[0]}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[12.5px] font-medium">{p.name}</span>
          {p.requiresKey && !p.apiKey && <span title="API key required" className="size-1.5 rounded-full bg-amber-400 shrink-0" />}
        </span>
        <span className="block text-[10.5px] text-slate-500 truncate">{p.models.length ? `${on}/${p.models.length} models enabled` : p.category === "local" ? "local runtime" : "no models yet"}</span>
      </span>
      <Switch on={p.enabled} title={`${p.enabled ? "Disable" : "Enable"} ${p.name}`} onChange={onToggle} />
    </div>
  );
}

function ProviderList({ all, list, q, setQ, sel, setSel, currentId, onPick, onToggle, closed, setClosed, loading, onBulk }: {
  all: Provider[];
  list: Provider[];
  q: string;
  setQ: (v: string) => void;
  sel: Set<string>;
  setSel: React.Dispatch<React.SetStateAction<Set<string>>>;
  currentId: string | null;
  onPick: (id: string) => void;
  onToggle: (p: Provider, v: boolean) => void;
  closed: Record<string, boolean>;
  setClosed: (v: Record<string, boolean>) => void;
  loading: boolean;
  onBulk: (enabled: boolean) => void;
}) {
  const searching = !!q.trim();
  const ids = list.map((p) => p.id);
  const allSel = ids.length > 0 && ids.every((id) => sel.has(id));
  const someSel = ids.some((id) => sel.has(id));
  const selectAll = (on: boolean) =>
    setSel((s) => {
      const n = new Set(s);
      ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
      return n;
    });
  const groups = CATS.map((c) => ({ ...c, items: list.filter((p) => p.category === c.id) })).filter((g) => g.items.length > 0);
  const enabled = all.filter((p) => p.enabled).length;
  return (
    <div className="h-full flex flex-col min-w-0" style={{ minWidth: 220 }}>
      <div className="flex items-center gap-2 px-3 h-14 shrink-0">
        <Boxes className="size-4 text-violet-300" />
        <span className="text-sm font-semibold flex-1 truncate">Providers</span>
        <span className="badge" title={`${enabled} of ${all.length} enabled`}>{enabled}/{all.length} on</span>
      </div>
      <div className="px-3 pb-2.5 shrink-0 relative">
        <Search className="size-3.5 absolute left-6 top-1/2 -translate-y-[65%] text-slate-500" />
        <input className="input !h-9 !pl-8 !text-[13px]" placeholder="Search providers or models…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search providers" />
      </div>

      {/* selection options sit on top of the list */}
      <div className="px-3 pb-2.5 shrink-0 space-y-2 border-b border-white/[.06]">
        <div className="flex items-center gap-2">
          <SelectAll checked={allSel} some={someSel} onChange={selectAll} label={`Select all (${list.length})`} />
          <div className="flex-1" />
          <span className="text-[11px] text-slate-500 tabular-nums">{sel.size ? `${sel.size} selected` : "none selected"}</span>
        </div>
        <div className="flex gap-1.5">
          <button type="button" className="btn btn-sm btn-ok flex-1" disabled={!sel.size} onClick={() => onBulk(true)}><Check className="size-3.5" /> Enable</button>
          <button type="button" className="btn btn-sm flex-1" disabled={!sel.size} onClick={() => onBulk(false)}><X className="size-3.5" /> Disable</button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-1">
        {loading && !all.length && <div className="grid place-items-center py-14"><Loader2 className="size-5 animate-spin text-violet-300" /></div>}
        {groups.map((g) => {
          const open = searching || !closed[g.id];
          const count = g.items.reduce((s, p) => s + p.models.filter((m) => m.enabled).length, 0);
          return (
            <div key={g.id}>
              <button type="button" aria-expanded={open} title={g.hint} onClick={() => setClosed({ ...closed, [g.id]: !closed[g.id] })} className={cx("w-full flex items-center gap-1.5 h-8 px-2 rounded-lg text-[11px] font-semibold uppercase tracking-wider text-slate-500 hover:text-slate-300 hover:bg-white/[.04]", searching && "cursor-default hover:bg-transparent")}>
                <Chevron open={open} className="size-3.5" />
                <span className={cx("size-1.5 rounded-full shrink-0", g.dot)} />
                <span className="truncate">{g.label}</span>
                <span className="ml-auto badge normal-case font-normal">{g.items.length}{count ? ` · ${count} models` : ""}</span>
              </button>
              {open && (
                <div className="space-y-0.5 mt-0.5">
                  {g.items.map((p) => (
                    <ProviderRow key={p.id} p={p} active={currentId === p.id} checked={sel.has(p.id)} onPick={() => onPick(p.id)} onCheck={(on) => { const n = new Set(sel); if (on) n.add(p.id); else n.delete(p.id); setSel(n); }} onToggle={(v) => onToggle(p, v)} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {!loading && !list.length && <div className="text-center text-[12px] text-slate-500 py-12">No providers match your search.</div>}
      </div>
    </div>
  );
}

/* ───────────────────────── page ───────────────────────── */
export default function Providers() {
  const mobile = useIsMobile();
  const { data, loading, error, reload } = useApi<Provider[]>("/providers");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [rail, setRail] = useLocal("providers-panel-open", true);
  const [pw, setPw] = useLocal("providers-panel-w", 320);
  const { onDown: dPanel, active: aPanel } = useResize("x", pw, setPw, 264, 520);
  const [picked, setPicked] = useLocal("providers-active", "");
  const [listM, setListM] = useState(false);
  const [closed, setClosed] = useLocal<Record<string, boolean>>("providers-groups", {});
  const [drafts, setDrafts] = useState<Drafts>({});
  const [d, setD] = useState<Record<string, string>>({ name: "", baseUrl: "", apiKey: "", apiKeyMode: "none", ep_chat: "/chat/completions", ep_models: "/models" });
  const [busy, setBusy] = useState(false);

  const all = useMemo(() => data ?? [], [data]);
  const ql = q.trim().toLowerCase();
  const list = useMemo(() => all.filter((p) => !ql || `${p.name} ${p.description ?? ""} ${p.baseUrl} ${p.models.map((m) => m.id).join(" ")}`.toLowerCase().includes(ql)), [all, ql]);
  // the provider opened in the detail area: the last one picked, otherwise the first one
  const current = all.find((p) => p.id === picked) ?? all[0] ?? null;
  const modelsReady = all.filter((p) => p.enabled).reduce((s, p) => s + p.models.filter((m) => m.enabled).length, 0);

  const bulk = async (enabled: boolean) => {
    if (!sel.size) return;
    await api("/providers/bulk", { method: "PUT", body: { ids: [...sel], enabled } });
    toast(`${sel.size} provider(s) ${enabled ? "enabled" : "disabled"}`);
    setSel(new Set());
    reload(true);
  };
  const toggleOne = async (p: Provider, v: boolean) => {
    await api(`/providers/${p.id}`, { method: "PUT", body: { enabled: v } });
    reload();
  };
  const create = async () => {
    setBusy(true);
    try {
      const body = fromDraft(d);
      const p = await api<Provider>("/providers", { method: "POST", body: { ...body, requiresKey: !!body.apiKey, enabled: true } });
      setAdding(false);
      toast("Provider created — detecting the endpoints and fetching the models…", "info");
      await api(`/providers/${p.id}/detect`, { method: "POST", silent: true }).catch(() => undefined);
      let n = 0;
      try {
        const r = await api<Provider>(`/providers/${p.id}/fetch-models`, { method: "POST" });
        n = Array.isArray(r?.models) ? r.models.length : 0;
      } catch (e) {
        // The provider is there — only the model list is missing. Say what is wrong.
        toast(`The provider was created, but the models could not be fetched: ${(e as Error)?.message || e}`, "err");
      }
      // The endpoints are checked once more — now a real model is known, so the
      // chat path of the provider is found reliably.
      await api(`/providers/${p.id}/detect`, { method: "POST", silent: true }).catch(() => undefined);
      toast(n ? `Provider created — ${n} model${n === 1 ? "" : "s"} fetched` : "Provider created — the provider answered, but it has no models", n ? "ok" : "info");
      setPicked(p.id);
      reload();
    } catch (e) {
      // The reason is shown — a silent failure would look like a broken button.
      toast(`The provider was not created: ${(e as Error)?.message || e}`, "err");
    }
    setBusy(false);
  };

  const listProps = {
    all, list, q, setQ, sel, setSel, loading, closed, setClosed, onBulk: bulk, onToggle: toggleOne,
    currentId: current?.id ?? null,
    onPick: (id: string) => { setPicked(id); setListM(false); },
  };

  return (
    <div className="h-full flex min-w-0 relative">
      {/* provider list: an inline sidebar on desktop (pushes the configuration area, never covers
          the main sidebar); collapsed = width 0 and inert. Phones get a drawer, like the main menu. */}
      {!mobile && (
        <aside
          style={{ width: rail ? pw : 0, maxWidth: rail ? "clamp(240px, 40%, 480px)" : 0 }}
          inert={!rail}
          aria-hidden={!rail}
          className={cx("relative shrink-0 overflow-hidden ease-out bg-[var(--panel)]", rail ? "shadow-[1px_0_0_var(--line)]" : "pointer-events-none", !aPanel && "transition-[width] duration-200")}
        >
          <ProviderList {...listProps} />
          <div onPointerDown={dPanel} className={cx("absolute top-0 bottom-0 right-0 w-[6px] cursor-col-resize touch-none", aPanel && "active")}>
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[3px] rounded-full transition-colors hover:bg-violet-400/40" />
          </div>
        </aside>
      )}
      {mobile && listM && (
        <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Provider list">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setListM(false)} />
          <div className="absolute left-0 top-0 bottom-0 w-[88%] max-w-sm bg-[var(--panel)] fade-up">
            <div className="absolute top-3 right-2 z-10"><button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setListM(false)} title="Close provider list" aria-label="Close provider list"><X className="size-4" /></button></div>
            <ProviderList {...listProps} />
          </div>
        </div>
      )}

      <section className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 shrink-0 flex items-center gap-2 px-3 sm:px-5 relative z-20 shadow-[0_1px_0_var(--line)]">
          {mobile ? (
            <button type="button" className="btn btn-ghost btn-icon" onClick={() => setListM(true)} title="Provider list" aria-label="Provider list"><Boxes className="size-[18px]" /></button>
          ) : (
            <PanelButton side="left" open={rail} onClick={() => setRail(!rail)} label="provider list" />
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-[15px] font-semibold tracking-tight leading-tight truncate">Providers &amp; models</h1>
            <p className="text-[11.5px] text-slate-500 truncate hidden sm:block">{all.length} providers · {all.filter((p) => p.enabled).length} enabled · {modelsReady.toLocaleString()} models ready</p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => reload()} title="Refresh" aria-label="Refresh providers"><RefreshCw className="size-[18px]" /></button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdding(true)}><Plus className="size-3.5" /> <span className="hidden sm:inline">Custom provider</span><span className="sm:hidden">Add</span></button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="p-4 sm:p-6 max-w-[1180px]">
            {loading && !data ? (
              <div className="grid place-items-center py-24"><Loader2 className="size-6 animate-spin text-violet-300" /></div>
            ) : error ? (
              <LoadError error={error} onRetry={() => reload()} what="The provider list" />
            ) : current ? (
              <ProviderDetail key={current.id} p={current} reload={() => reload(true)} drafts={drafts} setDrafts={setDrafts} onDeleted={() => setPicked("")} />
            ) : (
              <div className="card p-10 grid place-items-center text-center min-h-[420px]">
                <div>
                  <div className="size-16 rounded-2xl bg-gradient-to-br from-violet-500/25 to-cyan-400/15 grid place-items-center mx-auto mb-4 ring-1 ring-white/10"><Boxes className="size-7 text-violet-200" /></div>
                  <div className="text-[15px] font-medium text-slate-200">No providers yet</div>
                  <div className="text-[12.5px] text-slate-500 mt-1 max-w-sm">Add a custom provider to configure its connection, fetch and manage models, run capability tests, and enable or disable it.</div>
                  <button type="button" className="btn btn-primary mt-5" onClick={() => setAdding(true)}><Plus className="size-4" /> Custom provider</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <Modal open={adding} onClose={() => setAdding(false)} wide title="Add custom provider" footer={<><button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={busy || !d.name || !d.baseUrl} onClick={create}>{busy ? <Spinner /> : <Plus className="size-4" />} Create &amp; auto-configure</button></>}>
        <ProviderForm d={d} set={(k, v) => setD((x) => ({ ...x, [k]: v }))} isNew />
        <p className="text-xs text-slate-500 mt-4">After creating, Lumivane probes the base URL to auto-detect chat / image / video endpoints and fetches the model list.</p>
      </Modal>
    </div>
  );
}
