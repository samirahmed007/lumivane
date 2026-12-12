"use client";
import { Download, Monitor, Save, Settings as Cog } from "lucide-react";
import { useEffect, useState } from "react";
import { api, toast, useApi } from "@/lib/client";
import type { Settings } from "@/lib/types";
import { PageShell } from "../Shell";
import { Field, LoadError, PageHeader, Spinner, Switch } from "../ui";
import { ModelPicker } from "../ModelPicker";
import { ThemePicker } from "../ThemeSwitch";

/* ───────────── the local connector ───────────── */

interface BridgeSession {
  id: string;
  name: string;
  platform: string;
  os?: string;
  online: boolean;
  lastSeen: number;
  workspaceRoot?: string;
  preferred: boolean;
}
interface BridgeStatus {
  configured: boolean;
  connected: boolean;
  activeId: string | null;
  sessions: BridgeSession[];
}

/** The panel that shows the local connector ("bridge") of the instance. */
function ConnectorPanel() {
  const { data, reload } = useApi<BridgeStatus>("/bridge/status");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    setOrigin(window.location.origin);
    const saved = localStorage.getItem("lumivane.bridge.token") || "";
    if (saved) setToken(saved);
  }, []);
  // The status is polled: the connector connects and disconnects on its own.
  useEffect(() => {
    const t = setInterval(() => reload(), 5000);
    return () => clearInterval(t);
  }, [reload]);

  const rotate = async () => {
    setBusy(true);
    try {
      const r = await api<{ token: string }>("/bridge/token", { method: "POST", body: {} });
      localStorage.setItem("lumivane.bridge.token", r.token);
      setToken(r.token);
      toast("The connector token was changed — restart the connector with the new token.");
      reload();
    } catch {
      /* logged */
    }
    setBusy(false);
  };
  const prefer = async (id: string) => {
    await api("/bridge/prefer", { method: "POST", body: { id } }).catch(() => undefined);
    reload();
  };
  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg);
    } catch {
      toast("Could not copy — select the text and copy it manually.");
    }
  };
  if (!data) return <div className="card p-5"><div className="grid place-items-center py-6"><Spinner className="size-5" /></div></div>;
  const cmd = token ? `node scripts/bridge.js --cloud ${origin} --token ${token}` : "";
  return (
    <div className="card p-5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold flex items-center gap-2"><Monitor className="size-4" /> Local connector</h2>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            A deployment in the cloud has no file system of its own. The connector is a small program that runs on your
            computer and carries out the file and shell commands for the agent, the skills, the terminal and the
            workspace. A local installation uses its own disk and needs no connector.
          </p>
        </div>
        <span className={"badge " + (data.connected ? "badge-ok" : data.configured ? "badge-warn" : "")}>
          {data.connected ? "connected" : data.configured ? "waiting for a machine" : "not set up"}
        </span>
      </div>

      {data.configured ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <code className="input flex-1 min-w-[240px] font-mono text-xs truncate">{token || "the token is hidden — click “Show token”"}</code>
            {!token && (
              <button className="btn" onClick={async () => {
                const r = await api<{ token: string }>("/bridge/token", { method: "POST", body: {} }).catch(() => null);
                if (r?.token) {
                  localStorage.setItem("lumivane.bridge.token", r.token);
                  setToken(r.token);
                }
              }}>
                Show token
              </button>
            )}
            {token && <button className="btn" onClick={() => copy(token, "The token was copied.")}>Copy token</button>}
            <button className="btn" disabled={busy} onClick={rotate}>{busy ? <Spinner /> : null} New token</button>
          </div>
          {cmd && (
            <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3">
              <div className="text-xs text-slate-500 mb-1">Run this on the computer you want to connect:</div>
              <code className="text-xs font-mono break-all text-slate-300">{cmd}</code>
            </div>
          )}
          {data.sessions.length > 0 && (
            <div className="space-y-1">
              {data.sessions.map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-lg border border-slate-800 px-3 py-2">
                  <span className={"size-2 rounded-full " + (s.online ? "bg-emerald-400" : "bg-slate-600")} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm truncate">{s.name} <span className="text-xs text-slate-500">· {s.platform}</span></div>
                    <div className="text-xs text-slate-500 truncate">{s.online ? "online" : "offline"} {s.workspaceRoot ? `· ${s.workspaceRoot}` : ""}</div>
                  </div>
                  {s.preferred ? <span className="text-xs text-emerald-400">in use</span> : <button className="btn" onClick={() => prefer(s.id)}>Use this one</button>}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="flex items-center gap-2">
          <button className="btn btn-primary" disabled={busy} onClick={rotate}>{busy ? <Spinner /> : null} Set up the connector</button>
          <span className="text-xs text-slate-500">A token is created — the connector uses it to prove its identity.</span>
        </div>
      )}
    </div>
  );
}

/* A labelled switch row. It takes only props, so it is defined once: a component created inside a
   render is a new component every time and would remount its switch on each change. */
function Row({ label, sub, v, on }: { label: string; sub: string; v: boolean; on: (b: boolean) => void }) {
  return (
    <div className="flex items-center gap-4 py-3"><div className="flex-1"><div className="text-sm font-medium">{label}</div><div className="text-xs text-slate-500">{sub}</div></div><Switch on={v} onChange={on} title={label} /></div>
  );
}

export default function SettingsPage() {
  const { data, setData, error, reload } = useApi<Settings>("/settings");
  const [s, setS] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setS(data);
  }, [data]);
  if (error) return <PageShell><LoadError error={error} onRetry={() => reload()} what="Settings" /></PageShell>;
  if (!s) return <PageShell><div className="grid place-items-center py-24"><Spinner className="size-6" /></div></PageShell>;
  const up = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  const num = (k: keyof Settings, min = 0, max = 1e7) => <input className="input" type="number" min={min} max={max} value={Number(s[k])} onChange={(e) => up(k, Number(e.target.value) as never)} />;
  const save = async () => {
    setSaving(true);
    try {
      setData(await api<Settings>("/settings", { method: "PUT", body: s }));
      toast("Settings saved");
    } catch (e) {
      toast(`The settings were not saved: ${(e as Error)?.message || e}`, "err");
    }
    setSaving(false);
  };
  return (
    <PageShell>
      <PageHeader title="Settings" sub="Defaults, agent behaviour and long-task engine." icon={<Cog className="size-5" />}>
        <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? <Spinner /> : <Save className="size-4" />} Save settings</button>
      </PageHeader>
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="card p-5 space-y-4">
          <h2 className="font-semibold">Models</h2>
          <Field label="Default model"><ModelPicker value={s.defaultRef} onChange={(r) => up("defaultRef", r)} /></Field>
          <Field label="Retries per model before fallback" hint="Models/providers flagged “single attempt” are never retried."><div className="max-w-[140px]">{num("retries", 0, 6)}</div></Field>
          <Field label="Max output tokens per request (0 = provider default)" hint="Long answers are automatically continued when the provider cuts them off."><div className="max-w-[200px]">{num("maxOutputTokens")}</div></Field>
          <Field label="Stream idle timeout (seconds)" hint="If a provider sends nothing for this long the request is retried / continued."><div className="max-w-[140px]">{num("idleTimeoutSec", 20, 1800)}</div></Field>
          <Field label="Custom system prompt (added to every chat)"><textarea className="input min-h-[110px]" value={s.systemPrompt} onChange={(e) => up("systemPrompt", e.target.value)} placeholder="e.g. Always answer in British English." /></Field>
        </div>
        <div className="card p-5 space-y-2">
          <h2 className="font-semibold mb-2">Appearance</h2>
          <div className="text-xs text-slate-500 mb-3">Choose the theme for the whole app. “System” follows your operating system and switches automatically.</div>
          <ThemePicker />
        </div>
        <div className="card p-5 space-y-2">
          <h2 className="font-semibold mb-2">Agent & long-horizon engine</h2>
          <Row label="Auto-approve file edits" sub="Skip permission prompts for patches / overwrites inside the managed workspace. Local folders always ask." v={s.autoApproveEdits} on={(v) => up("autoApproveEdits", v)} />
          <Row label="Web search tool" sub="Allow the Web mode and the agent's web_search / fetch_url tools." v={s.searchEnabled} on={(v) => up("searchEnabled", v)} />
          <div className="grid grid-cols-2 gap-4 pt-2">
            <Field label="Edit prompt auto-approve (seconds)" hint="0 = wait forever. Managed-workspace edits are approved automatically after this wait so long runs never stall. Local folders are never auto-approved."><div className="max-w-[160px]">{num("editApprovalTimeoutSec", 0, 3600)}</div></Field>
            <Field label="Context window (tokens)" hint="Used when a model has no known size."> {num("contextWindow", 2000, 2e6)}</Field>
            <Field label="Compact at (0.3–0.95)" hint="Share of the window that triggers auto-compaction.">{num("compactThreshold", 0.3, 0.95)}</Field>
            <Field label="Max agent iterations" hint="Safety cap on tool steps per run.">{num("maxIterations", 5, 5000)}</Field>
            <Field label="Read-aloud speed">{num("ttsRate", 0.5, 2)}</Field>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed pt-2">Runs live on the server, not in your browser tab: closing or reloading the page doesn&apos;t stop the agent. Open the chat again and it re-attaches to the live stream. Cut-off replies are continued automatically, and earlier context is summarised when the window fills.</p>
        </div>
        <div className="lg:col-span-2">
          <ConnectorPanel />
        </div>
        <div className="card p-5 lg:col-span-2">
          <h2 className="font-semibold mb-2">Install as an app</h2>
          <p className="text-sm text-slate-400 mb-3">Lumivane is a PWA: use your browser&apos;s “Install app” option (or the Install button in the sidebar) on desktop, Android and iOS (Share → Add to Home Screen). For a system-tray desktop build that keeps the local server running in the background, see <code>desktop/README.md</code> in the project.</p>
          <a className="btn" href="/manifest.webmanifest"><Download className="size-4" /> View web manifest</a>
        </div>
      </div>
    </PageShell>
  );
}
