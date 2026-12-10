"use client";
import { Check, Copy, Eye, EyeOff, KeyRound, Layers, Plus, Trash2, Terminal, Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, copyText, cx, timeAgo, toast, useApi } from "@/lib/client";
import type { ApiKey, Combo, Settings } from "@/lib/types";
import { PageShell } from "../Shell";
import { Chevron, Field, LoadError, PageHeader, Switch, Tabs } from "../ui";

function CopyRow({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="lbl">{label}</div>
      <div className="flex gap-2">
        <div className={cx("input flex items-center overflow-x-auto whitespace-nowrap select-all", mono && "font-mono text-xs")}>{value}</div>
        <button className="btn btn-icon" onClick={() => copyText(value, `${label} copied`)} title={`Copy ${label}`} aria-label={`Copy ${label}`}><Copy className="size-4" /></button>
      </div>
    </div>
  );
}

function KeyRow({ k, reload }: { k: ApiKey; reload: () => void }) {
  const [show, setShow] = useState(false);
  return (
    <div className={cx("card2 p-3.5", !k.enabled && "opacity-60")}>
      <div className="flex items-center gap-3 flex-wrap">
        <div className="size-9 rounded-xl bg-violet-500/20 grid place-items-center"><KeyRound className="size-4 text-violet-200" /></div>
        <div className="min-w-0 flex-1">
          <div className="font-medium text-sm">{k.name}</div>
          <div className="text-[11px] text-slate-500">created {timeAgo(k.createdAt)} · {k.uses || 0} calls{k.lastUsedAt ? ` · last used ${timeAgo(k.lastUsedAt)}` : ""}</div>
        </div>
        <Switch on={k.enabled} title={`${k.enabled ? "Disable" : "Enable"} key ${k.name}`} onChange={async (v) => { await api(`/keys/${k.id}`, { method: "PUT", body: { enabled: v } }); reload(); }} />
        <button className="btn btn-sm btn-icon" onClick={() => setShow(!show)} title={show ? "Hide key" : "Reveal key"} aria-label={show ? "Hide key" : "Reveal key"} aria-pressed={show}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
        <button className="btn btn-sm btn-icon" onClick={() => copyText(k.key, "API key copied")} title="Copy key" aria-label="Copy API key"><Copy className="size-4" /></button>
        <button className="btn btn-sm btn-danger btn-icon" onClick={async () => { if (window.confirm(`Delete key “${k.name}”? Clients using it will stop working.`)) { await api(`/keys/${k.id}`, { method: "DELETE" }); reload(); } }} title="Delete key" aria-label="Delete key"><Trash2 className="size-4" /></button>
      </div>
      <div className="mt-2.5 font-mono text-xs px-3 py-2 rounded-lg bg-[var(--code-bg)] text-[color:var(--code-text)] break-all select-all">{show ? k.key : k.key.slice(0, 8) + "•".repeat(28)}</div>
    </div>
  );
}

export default function Gateway() {
  const keys = useApi<ApiKey[]>("/keys");
  const combos = useApi<Combo[]>("/combos");
  const settings = useApi<Settings>("/settings");
  const [origin, setOrigin] = useState("");
  const [name, setName] = useState("");
  const [guide, setGuide] = useState("claude");
  const [keyId, setKeyId] = useState("");
  const [model, setModel] = useState("");
  const [showAll, setShowAll] = useState(false);
  useEffect(() => setOrigin(location.origin), []);
  const failed = keys.error || combos.error || settings.error;
  const enabledCombos = (combos.data || []).filter((c) => c.enabled);
  const key = (keys.data || []).find((k) => k.id === keyId) || (keys.data || [])[0];
  const mdl = model || enabledCombos[0]?.name || "auto";
  const K = key?.key || "<create an API key above>";
  const snippets = useMemo(
    () => ({
      claude: `# Claude Code (CLI or Desktop) → routed through Lumivane\nexport ANTHROPIC_BASE_URL="${origin}"\nexport ANTHROPIC_AUTH_TOKEN="${K}"\nexport ANTHROPIC_MODEL="${mdl}"\nexport ANTHROPIC_SMALL_FAST_MODEL="${mdl}"\nclaude`,
      cline: `Provider:  OpenAI Compatible   (Cline / Kilo Code / Roo Code / Continue)\nBase URL:  ${origin}/v1\nAPI Key:   ${K}\nModel ID:  ${mdl}`,
      codex: `# Codex CLI / any OpenAI SDK based tool\nexport OPENAI_BASE_URL="${origin}/v1"\nexport OPENAI_API_KEY="${K}"\ncodex --model ${mdl}`,
      curl: `curl ${origin}/v1/chat/completions \\\n  -H "Authorization: Bearer ${K}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"${mdl}","messages":[{"role":"user","content":"Hello!"}],"stream":true}'\n\n# Anthropic format\ncurl ${origin}/v1/messages \\\n  -H "x-api-key: ${K}" -H "anthropic-version: 2023-06-01" -H "Content-Type: application/json" \\\n  -d '{"model":"${mdl}","max_tokens":1024,"messages":[{"role":"user","content":"Hello!"}]}'`,
      python: `from openai import OpenAI\nclient = OpenAI(base_url="${origin}/v1", api_key="${K}")\nr = client.chat.completions.create(model="${mdl}", messages=[{"role":"user","content":"Hello!"}])\nprint(r.choices[0].message.content)\n\n# images\nclient.images.generate(model="auto", prompt="a lighthouse at dusk")`,
      vscode: `# VS Code → Continue (config.yaml)\nmodels:\n  - name: Lumivane ${mdl}\n    provider: openai\n    model: ${mdl}\n    apiBase: ${origin}/v1\n    apiKey: ${K}\n\n# Antigravity / Copilot-compatible BYOK / other extensions: choose "OpenAI-compatible", paste Base URL + key + model ID.`,
    }),
    [origin, K, mdl],
  );
  // The early return has to stay behind every hook — otherwise the number of
  // hooks changes between renders and React breaks.
  if (failed) return <PageShell><LoadError error={failed} onRetry={() => { keys.reload(); combos.reload(); settings.reload(); }} what="Gateway data" /></PageShell>;
  const create = async () => {
    await api("/keys", { method: "POST", body: { name: name || "API key" } });
    setName("");
    toast("API key generated");
    keys.reload(true);
  };
  return (
    <PageShell>
      <PageHeader title="API keys & gateway" sub="Use Lumivane as one endpoint for Claude Code, Cline, Codex, VS Code and any OpenAI / Anthropic compatible client." icon={<KeyRound className="size-5" />} />

      <div className="grid lg:grid-cols-2 gap-4 mb-6">
        <div className="card p-5 space-y-3">
          <div className="font-semibold flex items-center gap-2"><Zap className="size-4 text-amber-300" /> Endpoints</div>
          <CopyRow label="OpenAI-compatible base URL" value={`${origin}/v1`} />
          <CopyRow label="Anthropic-compatible base URL (Claude Code)" value={origin} />
          <div className="text-xs text-slate-500 leading-relaxed">Chat <code>/v1/chat/completions</code> · Anthropic <code>/v1/messages</code> · Images <code>/v1/images/generations</code> · Video <code>/v1/videos</code> · Models <code>/v1/models</code>. Streaming, tool calls and failover are handled automatically.</div>
          <div className="flex items-center gap-3 pt-1">
            <Switch on={settings.data?.gatewayRequireAuth ?? true} title="Require API key" onChange={async (v) => { settings.setData(await api("/settings", { method: "PUT", body: { gatewayRequireAuth: v } })); }} />
            <span className="text-sm">Require API key</span>
          </div>
          <div className="flex items-center gap-3">
            <Switch on={settings.data?.gatewayUnknownModel === "default"} title="Route unknown model names to the default model" onChange={async (v) => { settings.setData(await api("/settings", { method: "PUT", body: { gatewayUnknownModel: v ? "default" : "error" } })); }} />
            <span className="text-sm">Unknown model names → route to my default model <span className="text-slate-500">(lets tools send names like claude-sonnet-4-5)</span></span>
          </div>
        </div>
        <div className="card p-5">
          <div className="font-semibold flex items-center gap-2 mb-3"><Plus className="size-4 text-violet-300" /> Generate API key</div>
          <div className="flex gap-2 mb-4">
            <input className="input" placeholder="Key name (e.g. Claude Code laptop)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} />
            <button className="btn btn-primary" onClick={create}><Plus className="size-4" /> Generate</button>
          </div>
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
            {(keys.data || []).map((k) => <KeyRow key={k.id} k={k} reload={() => keys.reload(true)} />)}
            {keys.data && !keys.data.length && <div className="text-sm text-slate-500 text-center py-8">No keys yet. Generate one to connect external tools.</div>}
          </div>
        </div>
      </div>

      <div className="card p-5 mb-6">
        <div className="flex items-center gap-2 mb-1"><Layers className="size-4 text-violet-300" /><span className="font-semibold">Routable models</span><span className="badge">{enabledCombos.length + 1} custom</span></div>
        <p className="text-xs text-slate-400 mb-3">Use any of these IDs as the <code>model</code> in your tools. Combos route through their ordered fallback list.</p>
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {[{ name: "auto", description: "Automatic fallback chain", targets: [] as unknown[] }, ...enabledCombos].map((c) => (
            <button key={c.name} onClick={() => { copyText(c.name, "Model ID copied"); setModel(c.name); }} className={cx("card2 p-3 text-left hover:bg-white/[.07] transition group", mdl === c.name && "ring-1 ring-violet-400/50")}>
              <div className="flex items-center gap-2"><span className="font-mono text-[13px] font-semibold text-violet-200 break-all">{c.name}</span><Copy className="size-3.5 ml-auto text-slate-500 group-hover:text-[color:var(--text)] shrink-0" /></div>
              <div className="text-[11px] text-slate-500 mt-1">{c.description || `${(c.targets as unknown[]).length} models`} · click to copy & use in examples</div>
            </button>
          ))}
        </div>
        <button type="button" className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-[color:var(--text)] mt-3" onClick={() => setShowAll(!showAll)} aria-expanded={showAll}><Chevron open={showAll} className="size-3.5" />{showAll ? "Hide" : "Show"} direct model IDs (<code>provider/model</code>)</button>
        {showAll && <p className="text-xs text-slate-500 mt-2">Every enabled model is also reachable as <code>providerId/modelId</code> — see <code>GET {origin}/v1/models</code>.</p>}
      </div>

      <div className="card p-5">
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <Terminal className="size-4 text-emerald-300" /><span className="font-semibold flex-1">Connect your tools</span>
          <select className="input !w-auto" value={key?.id || ""} onChange={(e) => setKeyId(e.target.value)}>{(keys.data || []).map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}{!keys.data?.length && <option>no key</option>}</select>
          <select className="input !w-auto font-mono" value={mdl} onChange={(e) => setModel(e.target.value)}><option value="auto">auto</option>{enabledCombos.map((c) => <option key={c.id}>{c.name}</option>)}</select>
        </div>
        <div className="overflow-x-auto mb-3"><Tabs value={guide} onChange={setGuide} tabs={[{ id: "claude", label: "Claude Code" }, { id: "cline", label: "Cline / Kilo / Roo" }, { id: "codex", label: "Codex CLI" }, { id: "vscode", label: "VS Code" }, { id: "python", label: "Python SDK" }, { id: "curl", label: "curl" }]} /></div>
        <div className="relative">
          <pre className="rounded-xl bg-[var(--code-bg)] p-4 pr-24 text-xs font-mono overflow-x-auto leading-relaxed text-[color:var(--code-text)] whitespace-pre-wrap break-all">{snippets[guide as keyof typeof snippets]}</pre>
          <button className="btn btn-sm absolute top-2 right-2" onClick={() => copyText(snippets[guide as keyof typeof snippets], "Snippet copied")}><Copy className="size-3.5" /> Copy</button>
        </div>
        <div className="text-xs text-slate-500 mt-2 flex items-center gap-1.5"><Check className="size-3.5 text-emerald-400" /> Claude Code uses <code>/v1/messages</code> (Anthropic format with tool use + streaming) — translated to whichever provider serves your model.</div>
      </div>
    </PageShell>
  );
}
