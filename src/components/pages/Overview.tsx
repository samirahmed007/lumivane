"use client";
import Link from "next/link";
import { ArrowRight, Boxes, Clapperboard, Copy, Cpu, FolderTree, HardDrive, KeyRound, Layers, MessagesSquare, Network, Plug, Server, Sparkles, Workflow, Check, Circle, Zap, Image as ImageIcon, Film, ShieldCheck, Terminal, Puzzle } from "lucide-react";
import { useEffect, useState } from "react";
import { copyText, cx, timeAgo, useApi } from "@/lib/client";
import { PageShell } from "../Shell";
import { Logo, LoadError, Spinner } from "../ui";
import { APP_AUTHOR, APP_VERSION } from "@/lib/version";

interface Ov {
  providers: { total: number; enabled: number; freeNoKey: number; needKey: number };
  models: { chat: number; image: number; video: number; total: number };
  combos: number;
  keys: number;
  chats: number;
  media: number;
  projects: number;
  mcp: { total: number; connected: number; enabled: number };
  chain: number;
  defaultRef: string;
  recentChats: { id: string; title: string; updatedAt: number }[];
  recentMedia: { id: string; kind: string; status: string; prompt: string }[];
  version: string;
}
interface About {
  name: string;
  tagline: string;
  version: string;
  author: string;
  runtime: { node: string; platform: string; uptimeSec: number; memoryMB: number; cpus: number; db: string };
  paths: { workspace: string; data: string };
}

export default function Overview() {
  const { data: o, error: oErr, reload: oReload } = useApi<Ov>("/overview");
  const { data: about } = useApi<About>("/about");
  const { data: health } = useApi<{ mediaError?: string }>("/health");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(location.origin), []);
  if (oErr) return <PageShell><LoadError error={oErr} onRetry={() => oReload()} what="The overview" /></PageShell>;
  if (!o) return <PageShell><div className="grid place-items-center py-24"><Spinner className="size-6" /></div></PageShell>;

  const Stat = ({ icon: I, label, value, sub, href, tone }: { icon: typeof Boxes; label: string; value: string | number; sub?: string; href: string; tone: string }) => (
    <Link href={href} className="card p-4 hover:bg-white/[.04] transition group">
      <div className="flex items-center gap-3">
        <span className={cx("size-10 rounded-xl grid place-items-center shrink-0", tone)}><I className="size-5" /></span>
        <div className="min-w-0"><div className="text-2xl font-semibold tabular-nums leading-none">{value}</div><div className="text-xs text-slate-400 mt-1 truncate">{label}</div></div>
        <ArrowRight className="size-4 ml-auto text-slate-600 group-hover:text-[color:var(--text)] group-hover:translate-x-0.5 transition shrink-0" />
      </div>
      {sub && <div className="text-[11px] text-slate-500 mt-3 truncate">{sub}</div>}
    </Link>
  );

  const steps = [
    { done: o.providers.enabled > 0, t: "Enable a provider", d: "APIsFreeLLM, Pollinations and ch.at work with no key.", href: "/providers" },
    { done: o.models.chat > 0, t: "Fetch & test models", d: "Pull model lists and run capability tests.", href: "/providers" },
    { done: o.combos > 0 || o.chain > 0, t: "Build a fallback chain or combo", d: "Order models across providers and expose them as one model ID.", href: "/routing" },
    { done: o.keys > 0, t: "Generate an API key", d: "Use Lumivane from Claude Code, Cline, Codex…", href: "/gateway" },
    { done: o.chats > 0, t: "Chat or run the Agent", d: "Open the Playground and build something.", href: "/playground" },
  ];
  const doneN = steps.filter((s) => s.done).length;

  const Section = ({ title, sub, children, href, hrefLabel }: { title: string; sub?: string; children: React.ReactNode; href?: string; hrefLabel?: string }) => (
    <section className="card p-5">
      <div className="flex items-start gap-3 mb-4">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{title}</div>
          {sub && <div className="text-xs text-slate-500 mt-0.5">{sub}</div>}
        </div>
        {href && <Link href={href} className="btn btn-sm shrink-0">{hrefLabel ?? "Open"}<ArrowRight className="size-3.5" /></Link>}
      </div>
      {children}
    </section>
  );

  const Row = ({ icon: I, label, value, tone = "text-slate-200" }: { icon: typeof Server; label: string; value: string; tone?: string }) => (
    <div className="flex items-center gap-2.5 py-1.5 text-[12.5px]">
      <I className="size-3.5 text-slate-500 shrink-0" />
      <span className="text-slate-400 shrink-0">{label}</span>
      <span className={cx("ml-auto truncate font-mono text-[11.5px]", tone)} title={value}>{value}</span>
    </div>
  );

  return (
    <PageShell wide>
      {/* A store that is not reachable makes the media and the cloud workspace unusable. */}
      {health?.mediaError && (
        <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/[.08] px-4 py-3 text-[12.5px] leading-relaxed text-amber-100/90">
          <b>The media store of this deployment is not available.</b> {health.mediaError} Everything else keeps working.
        </div>
      )}
      {/* Hero */}
      <div className="card aurora p-6 sm:p-8 mb-6 relative overflow-hidden">
        <div className="flex flex-col sm:flex-row gap-5 sm:items-center">
          <Logo size={72} />
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Welcome to <span className="gradient-text">Lumivane</span></h1>
            <p className="text-slate-300 mt-1.5 max-w-2xl text-sm sm:text-base">One gateway for every AI provider, a premium Playground with an agentic workspace, MCP tools and a Media Studio — all running on your machine, by {APP_AUTHOR}.</p>
            <div className="flex flex-wrap gap-2 mt-4">
              <Link href="/playground" className="btn btn-primary"><MessagesSquare className="size-4" /> Open Playground</Link>
              <Link href="/studio" className="btn"><Clapperboard className="size-4" /> Media Studio</Link>
              <Link href="/gateway" className="btn"><KeyRound className="size-4" /> Get API key</Link>
            </div>
          </div>
          <div className="shrink-0 flex flex-col items-start sm:items-end gap-1.5">
            <span className="badge badge-acc">v{o.version}</span>
            <span className="badge badge-ok"><ShieldCheck className="size-3" /> local-first</span>
            {about && <span className="text-[11px] text-slate-500 font-mono">{about.runtime.node} · {about.runtime.cpus} CPU</span>}
          </div>
        </div>
      </div>

      {/* Headline stats */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        <Stat icon={Boxes} label="Providers enabled" value={`${o.providers.enabled}/${o.providers.total}`} sub={`${o.providers.freeNoKey} free · no key${o.providers.needKey ? ` · ${o.providers.needKey} need a key` : ""}`} href="/providers" tone="bg-violet-500/20 text-violet-200" />
        <Stat icon={Sparkles} label="Models enabled" value={o.models.total} sub={`${o.models.chat} chat · ${o.models.image} image · ${o.models.video} video`} href="/providers" tone="bg-cyan-400/15 text-cyan-200" />
        <Stat icon={Layers} label="Combo models" value={o.combos} sub={`Fallback chain: ${o.chain || "auto"} model(s) · default ${o.defaultRef}`} href="/routing" tone="bg-amber-400/15 text-amber-200" />
        <Stat icon={Plug} label="MCP servers" value={`${o.mcp.connected}/${o.mcp.total}`} sub={`${o.mcp.enabled} enabled · built-in + free remote`} href="/mcp" tone="bg-emerald-400/15 text-emerald-200" />
      </div>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <Stat icon={MessagesSquare} label="Chats" value={o.chats} sub="History, rename, delete" href="/playground" tone="bg-violet-500/15 text-violet-200" />
        <Stat icon={FolderTree} label="Workspaces" value={o.projects} sub="Managed + local projects" href="/playground" tone="bg-cyan-400/12 text-cyan-200" />
        <Stat icon={Clapperboard} label="Media items" value={o.media} sub="Images + videos" href="/studio" tone="bg-fuchsia-400/15 text-fuchsia-200" />
        <Stat icon={KeyRound} label="API keys" value={o.keys} sub="For Claude Code, Cline, Codex" href="/gateway" tone="bg-amber-400/12 text-amber-200" />
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* Getting started */}
          <section className="card p-5">
            <div className="flex items-center mb-4">
              <div className="font-semibold">Get started</div>
              <span className="badge badge-acc ml-2">{doneN}/{steps.length}</span>
              <div className="flex-1" />
              <span className="text-[11px] text-slate-500">{doneN === steps.length ? "Everything is ready — start building." : "Complete the steps below to unlock the full platform."}</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/[.07] mb-4 overflow-hidden">
              <div className="h-full rounded-full bg-gradient-to-r from-violet-400 to-emerald-300 transition-all duration-700" style={{ width: `${(doneN / steps.length) * 100}%` }} />
            </div>
            <div className="space-y-1.5">
              {steps.map((s) => (
                <Link key={s.t} href={s.href} className="flex items-center gap-3 p-3 rounded-xl hover:bg-white/[.05] transition">
                  <span className={cx("size-6 rounded-full grid place-items-center shrink-0", s.done ? "bg-emerald-400 text-emerald-950" : "bg-white/[.08] text-slate-500")}>{s.done ? <Check className="size-3.5" strokeWidth={3.5} /> : <Circle className="size-3" />}</span>
                  <div className="min-w-0"><div className={cx("text-sm font-medium", s.done && "text-slate-400")}>{s.t}</div><div className="text-xs text-slate-500 truncate">{s.d}</div></div>
                  <ArrowRight className="size-4 ml-auto text-slate-600 shrink-0" />
                </Link>
              ))}
            </div>
          </section>

          {/* Recent activity */}
          <div className="grid sm:grid-cols-2 gap-5">
            <Section title="Recent chats" sub="Open any session and keep working" href="/playground" hrefLabel="Playground">
              {o.recentChats.length === 0 && <div className="text-xs text-slate-500">No chats yet — start one in the Playground.</div>}
              <div className="space-y-0.5">
                {o.recentChats.map((c) => (
                  <Link key={c.id} href="/playground" className="flex items-center gap-2 py-1.5 text-sm hover:text-[color:var(--text)] text-slate-300 group">
                    <MessagesSquare className="size-3.5 text-slate-600 group-hover:text-violet-300 shrink-0" />
                    <span className="truncate flex-1">{c.title}</span>
                    <span className="text-[11px] text-slate-600 shrink-0">{timeAgo(c.updatedAt)}</span>
                  </Link>
                ))}
              </div>
            </Section>
            <Section title="Recent media" sub="Images and videos you generated" href="/studio" hrefLabel="Studio">
              {o.recentMedia.length === 0 && <div className="text-xs text-slate-500">Nothing generated yet.</div>}
              <div className="space-y-0.5">
                {o.recentMedia.map((m) => (
                  <Link key={m.id} href="/studio" className="flex items-center gap-2 py-1.5 text-sm hover:text-[color:var(--text)] text-slate-300 group">
                    {m.kind === "video" ? <Film className="size-3.5 text-slate-600 group-hover:text-fuchsia-300 shrink-0" /> : <ImageIcon className="size-3.5 text-slate-600 group-hover:text-cyan-300 shrink-0" />}
                    <span className="truncate flex-1">{m.prompt || "Untitled"}</span>
                    <span className={cx("text-[10px] shrink-0", m.status === "done" ? "text-emerald-400" : m.status === "error" ? "text-rose-400" : "text-amber-400")}>{m.status}</span>
                  </Link>
                ))}
              </div>
            </Section>
          </div>
        </div>

        <div className="space-y-5">
          {/* Gateway */}
          <section className="card p-5">
            <div className="font-semibold mb-3 flex items-center gap-2"><Zap className="size-4 text-amber-300" /> Gateway</div>
            {[["OpenAI base URL", `${origin}/v1`], ["Anthropic base URL", origin]].map(([k, v]) => (
              <button key={k} onClick={() => copyText(v, `${k} copied`)} className="w-full text-left mb-2.5 group">
                <div className="lbl !mb-1">{k}</div>
                <div className="input flex items-center gap-2 font-mono text-xs"><span className="truncate flex-1">{v}</span><Copy className="size-3.5 text-slate-500 group-hover:text-[color:var(--text)] shrink-0" /></div>
              </button>
            ))}
            <div className="text-[11px] text-slate-500 leading-relaxed mb-3">Chat <code>/v1/chat/completions</code> · Anthropic <code>/v1/messages</code> · Images <code>/v1/images/generations</code> · Video <code>/v1/videos</code> · Models <code>/v1/models</code></div>
            <Link href="/gateway" className="text-xs text-violet-300 hover:text-[color:var(--text)]">Manage keys & setup guides →</Link>
          </section>

          {/* System status */}
          <section className="card p-5">
            <div className="font-semibold mb-3 flex items-center gap-2"><Server className="size-4 text-emerald-300" /> System status</div>
            <div className="divide-y divide-white/[.04]">
              <Row icon={HardDrive} label="Storage" value={about?.runtime.db ?? "…"} tone={about?.runtime.db?.startsWith("ok") ? "text-emerald-300" : "text-amber-300"} />
              <Row icon={Cpu} label="Runtime" value={about ? `${about.runtime.node} · ${about.runtime.memoryMB} MB` : "…"} />
              <Row icon={Terminal} label="Uptime" value={about ? `${Math.floor(about.runtime.uptimeSec / 60)} min` : "…"} />
              <Row icon={FolderTree} label="Workspace" value={about?.paths.workspace ?? "…"} />
              <Row icon={Puzzle} label="Skills / MCP" value={`${o.mcp.enabled} MCP servers enabled`} />
            </div>
            <Link href="/about" className="text-xs text-violet-300 hover:text-[color:var(--text)] mt-3 inline-block">Version history & diagnostics →</Link>
          </section>

          {/* Capabilities */}
          <div className="grid gap-4">
            {[
              { i: Workflow, t: "Agentic workspace", d: "Plan, write, patch, install, run and verify real projects with a live terminal, Monaco editor, preview and publish.", href: "/playground" },
              { i: Network, t: "Smart routing", d: "Automatic fallback chains and custom combo model IDs for Claude Code, Cline and Codex.", href: "/routing" },
              { i: FolderTree, t: "Skills & MCP", d: "Slash skills (even imported from GitHub) plus built-in and free remote MCP servers.", href: "/skills" },
            ].map((f) => (
              <Link key={f.t} href={f.href} className="card2 p-4 hover:bg-white/[.06] transition group">
                <div className="flex items-center gap-2"><f.i className="size-5 text-violet-300" /><div className="font-medium text-sm flex-1">{f.t}</div><ArrowRight className="size-3.5 text-slate-600 group-hover:text-[color:var(--text)]" /></div>
                <div className="text-xs text-slate-400 mt-1.5">{f.d}</div>
              </Link>
            ))}
          </div>
        </div>
      </div>

      <div className="text-center text-[11px] text-slate-600 mt-8">Lumivane v{APP_VERSION} · built by {APP_AUTHOR} · everything runs locally on your machine</div>
    </PageShell>
  );
}
