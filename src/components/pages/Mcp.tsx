"use client";
import { Check, Edit3, FlaskConical, Plug, Plus, PlugZap, Power, RefreshCw, Trash2, Wrench } from "lucide-react";
import { useState } from "react";
import { api, cx, timeAgo, toast, useApi } from "@/lib/client";
import type { McpConnection, McpServer } from "@/lib/types";
import { PageShell } from "../Shell";
import { Chevron, Field, Modal, PageHeader, Spinner, Switch } from "../ui";

interface Row {
  server: McpServer;
  connection: McpConnection;
  tools: { name: string; description?: string }[];
}

const statusBadge = (c: McpConnection) =>
  c.status === "connected" ? <span className="badge badge-ok">● connected</span> : c.status === "connecting" ? <span className="badge badge-warn">connecting…</span> : c.status === "error" ? <span className="badge badge-err">error</span> : <span className="badge">disconnected</span>;

function Card({ r, reload, onEdit }: { r: Row; reload: () => void; onEdit: (s: McpServer) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const { server: s, connection: c } = r;
  const act = async (name: string, path: string) => {
    setBusy(name);
    try {
      const res = await api<{ ok?: boolean; connection?: McpConnection; tools?: unknown[] }>(`/mcp/${s.id}/${path}`, { method: "POST" });
      if (path === "test") toast(res.ok ? `${s.name}: OK — ${res.connection?.toolCount} tools in ${res.connection?.latencyMs}ms` : `${s.name}: ${res.connection?.error || "failed"}`, res.ok ? "ok" : "err");
    } catch (e) {
      toast(`${s.name}: ${(e as Error)?.message || e}`, "err");
    }
    setBusy("");
    reload();
  };
  const F = ({ k, v }: { k: string; v?: React.ReactNode }) => (v === undefined || v === "" ? null : <div className="min-w-0"><div className="text-[10px] uppercase tracking-wider text-slate-500">{k}</div><div className="text-[12.5px] font-mono truncate">{v}</div></div>);
  return (
    <div className={cx("card overflow-hidden", !s.enabled && "opacity-70")}>
      <div className="flex items-center gap-3 p-4 cursor-pointer" onClick={() => setOpen(!open)}>
        <div className="size-10 rounded-xl grid place-items-center bg-gradient-to-br from-cyan-400/20 to-violet-500/20"><Plug className="size-5 text-cyan-200" /></div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold">{s.name}</span>{statusBadge(c)}<span className="badge">{s.transport}</span>{s.free && <span className="badge badge-ok">free</span>}{s.builtin && <span className="badge badge-acc">built-in</span>}</div>
          <div className="text-xs text-slate-500 truncate">{s.description}</div>
        </div>
        <span className="text-xs text-slate-500 hidden sm:block">{c.toolCount} tools</span>
        <Switch on={s.enabled} title={`${s.enabled ? "Disable" : "Enable"} ${s.name}`} onChange={async (v) => { await api(`/mcp/${s.id}`, { method: "PUT", body: { enabled: v } }); reload(); }} />
        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${s.name} details`} title={`${open ? "Collapse" : "Expand"} details`}>
          <Chevron open={open} className="size-4 text-slate-500" />
        </button>
      </div>
      {open && (
        <div className="px-4 pb-4 fade-up">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 rounded-xl bg-[var(--inset)] mb-3">
            <F k="status" v={c.status} />
            <F k="connected" v={String(c.connected)} />
            <F k="transport" v={c.transport} />
            <F k="tools" v={c.toolCount} />
            <F k="latency" v={c.latencyMs !== undefined ? `${c.latencyMs} ms` : undefined} />
            <F k="server" v={c.serverInfo?.name ? `${c.serverInfo.name} ${c.serverInfo.version || ""}` : undefined} />
            <F k="protocol" v={c.protocolVersion} />
            <F k="connected at" v={c.connectedAt ? timeAgo(c.connectedAt) : undefined} />
            <F k="last checked" v={c.lastCheckedAt ? timeAgo(c.lastCheckedAt) : undefined} />
            <F k="endpoint" v={s.url || (s.command ? `${s.command} ${(s.args || []).join(" ")}` : "in-process")} />
          </div>
          {c.error && <div className="text-xs text-rose-300 bg-rose-400/10 rounded-lg p-2.5 mb-3 whitespace-pre-wrap break-words">{c.error}</div>}
          <div className="flex flex-wrap gap-2 mb-3">
            <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => act("test", "test")}>{busy === "test" ? <Spinner className="size-3.5" /> : <FlaskConical className="size-3.5" />} Test</button>
            {c.connected ? <button className="btn btn-sm" disabled={!!busy || s.builtin} onClick={() => act("dis", "disconnect")}><Power className="size-3.5" /> Disconnect</button> : <button className="btn btn-sm" disabled={!!busy || !s.enabled} onClick={() => act("con", "connect")}>{busy === "con" ? <Spinner className="size-3.5" /> : <PlugZap className="size-3.5" />} Connect</button>}
            {!s.builtin && <button className="btn btn-sm" onClick={() => onEdit(s)}><Edit3 className="size-3.5" /> Edit</button>}
            {!s.builtin && <button className="btn btn-sm btn-danger ml-auto" onClick={async () => { if (window.confirm(`Delete ${s.name}?`)) { await api(`/mcp/${s.id}`, { method: "DELETE" }); reload(); } }}><Trash2 className="size-3.5" /> Delete</button>}
          </div>
          {r.tools.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-2">
              {r.tools.map((t) => <div key={t.name} className="card2 p-2.5"><div className="font-mono text-xs flex items-center gap-1.5"><Wrench className="size-3 text-slate-500" />{t.name}</div><div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{t.description}</div></div>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Mcp() {
  const { data, reload } = useApi<Row[]>("/mcp");
  const [edit, setEdit] = useState<Partial<McpServer> & { argsText?: string; envText?: string; headersText?: string } | null>(null);
  const save = async () => {
    if (!edit) return;
    try {
      const body = {
        ...edit,
        args: edit.argsText?.trim() ? edit.argsText.trim().split(/\s+/) : undefined,
        env: edit.envText?.trim() ? JSON.parse(edit.envText) : undefined,
        headers: edit.headersText?.trim() ? JSON.parse(edit.headersText) : undefined,
      };
      if (edit.id) await api(`/mcp/${edit.id}`, { method: "PUT", body });
      else await api("/mcp", { method: "POST", body });
      setEdit(null);
      reload(true);
    } catch (e) {
      toast("Invalid JSON in env/headers: " + (e as Error).message, "err");
    }
  };
  return (
    <PageShell>
      <PageHeader title="MCP servers" sub="Model Context Protocol client — built-in and free remote servers the agent can call. Status includes full connection fields." icon={<Plug className="size-5" />}>
        <button className="btn" onClick={() => reload(true)}><RefreshCw className="size-4" /> Refresh</button>
        <button className="btn btn-primary" onClick={() => setEdit({ name: "", transport: "http", enabled: true })}><Plus className="size-4" /> Add server</button>
      </PageHeader>
      <div className="card2 p-4 mb-5 text-sm text-slate-300 leading-relaxed">
        <b className="text-[color:var(--text)]">How it helps long tasks:</b> the built-in <i>Memory</i> and <i>Sequential Thinking</i> servers let the agent keep durable notes and structured plans that survive automatic context compaction; remote servers like DeepWiki / Context7 bring fresh documentation without bloating the prompt. Enabled servers are connected automatically when an Agent run starts.
      </div>
      <div className="space-y-3">{(data || []).map((r) => <Card key={r.server.id} r={r} reload={() => reload(true)} onEdit={(s) => setEdit({ ...s, argsText: (s.args || []).join(" "), envText: s.env ? JSON.stringify(s.env) : "", headersText: s.headers ? JSON.stringify(s.headers) : "" })} />)}</div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit MCP server" : "Add MCP server"} footer={<><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn btn-primary" disabled={!edit?.name} onClick={save}><Check className="size-4" /> Save</button></>}>
        {edit && (
          <div className="space-y-4">
            <Field label="Name"><input className="input" value={edit.name || ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Description"><input className="input" value={edit.description || ""} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label="Transport"><select className="input" value={edit.transport} onChange={(e) => setEdit({ ...edit, transport: e.target.value as McpServer["transport"] })}><option value="http">Streamable HTTP (remote)</option><option value="sse">SSE (remote, legacy)</option><option value="stdio">stdio (local command)</option></select></Field>
            {edit.transport === "stdio" ? (
              <>
                <Field label="Command"><input className="input font-mono" value={edit.command || ""} onChange={(e) => setEdit({ ...edit, command: e.target.value })} placeholder="npx" /></Field>
                <Field label="Arguments (space separated)"><input className="input font-mono" value={edit.argsText || ""} onChange={(e) => setEdit({ ...edit, argsText: e.target.value })} placeholder="-y @modelcontextprotocol/server-memory" /></Field>
                <Field label="Environment (JSON)"><input className="input font-mono" value={edit.envText || ""} onChange={(e) => setEdit({ ...edit, envText: e.target.value })} placeholder='{"API_KEY":"…"}' /></Field>
              </>
            ) : (
              <>
                <Field label="URL"><input className="input font-mono" value={edit.url || ""} onChange={(e) => setEdit({ ...edit, url: e.target.value })} placeholder="https://mcp.example.com/mcp" /></Field>
                <Field label="Headers (JSON)"><input className="input font-mono" value={edit.headersText || ""} onChange={(e) => setEdit({ ...edit, headersText: e.target.value })} placeholder='{"Authorization":"Bearer …"}' /></Field>
              </>
            )}
          </div>
        )}
      </Modal>
    </PageShell>
  );
}
