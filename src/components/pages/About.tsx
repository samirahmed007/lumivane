"use client";
import { Cpu, GitBranch, Heart, Info, Server } from "lucide-react";
import { useApi } from "@/lib/client";
import { PageShell } from "../Shell";
import { Logo, LoadError, PageHeader, Spinner } from "../ui";

interface About {
  name: string;
  tagline: string;
  version: string;
  author: string;
  changelog: { version: string; date: string; title: string; items: string[] }[];
  runtime: { node: string; platform: string; uptimeSec: number; memoryMB: number; cpus: number; db: string };
  paths: { workspace: string; data: string };
  deps: Record<string, string>;
}

export default function AboutPage() {
  const { data: a, error, reload } = useApi<About>("/about");
  if (error) return <PageShell><LoadError error={error} onRetry={() => reload()} what="About" /></PageShell>;
  if (!a) return <PageShell><div className="grid place-items-center py-24"><Spinner className="size-6" /></div></PageShell>;
  const Stat = ({ k, v }: { k: string; v: string | number }) => (
    <div className="card2 p-3"><div className="text-[10px] uppercase tracking-wider text-slate-500">{k}</div><div className="text-sm font-mono mt-0.5 break-all">{v}</div></div>
  );
  return (
    <PageShell>
      <PageHeader title="About" icon={<Info className="size-5" />} />
      <div className="card aurora p-6 sm:p-8 mb-6 flex flex-col sm:flex-row gap-6 items-start sm:items-center">
        <Logo size={88} />
        <div className="flex-1">
          <div className="text-3xl font-semibold gradient-text">{a.name}</div>
          <div className="text-slate-300 mt-1">{a.tagline}</div>
          <div className="flex flex-wrap gap-2 mt-3"><span className="badge badge-acc">v{a.version}</span><span className="badge badge-ok">PWA ready</span><span className="badge badge-cy">OpenAI + Anthropic gateway</span></div>
          <div className="mt-4 text-sm text-slate-300 flex items-center gap-2"><Heart className="size-4 text-rose-300" /> Designed &amp; developed by <b className="text-[color:var(--text)]">{a.author}</b></div>
        </div>
      </div>
      <div className="grid lg:grid-cols-2 gap-5 mb-6">
        <div className="card p-5">
          <div className="font-semibold flex items-center gap-2 mb-3"><Server className="size-4 text-violet-300" /> Runtime</div>
          <div className="grid grid-cols-2 gap-2.5">
            <Stat k="Node" v={a.runtime.node} /><Stat k="Platform" v={a.runtime.platform} /><Stat k="Uptime" v={`${Math.floor(a.runtime.uptimeSec / 60)} min`} /><Stat k="Memory" v={`${a.runtime.memoryMB} MB`} />
            <Stat k="CPU cores" v={a.runtime.cpus} /><Stat k="Database" v={a.runtime.db} /><Stat k="Workspace root" v={a.paths.workspace} /><Stat k="Data dir" v={a.paths.data} />
          </div>
        </div>
        <div className="card p-5">
          <div className="font-semibold flex items-center gap-2 mb-3"><Cpu className="size-4 text-cyan-300" /> Core libraries</div>
          <div className="grid grid-cols-2 gap-2.5 max-h-[260px] overflow-auto">{Object.entries(a.deps).map(([k, v]) => <Stat key={k} k={k} v={v} />)}</div>
        </div>
      </div>
      <div className="card p-5">
        <div className="font-semibold flex items-center gap-2 mb-4"><GitBranch className="size-4 text-emerald-300" /> Changelog</div>
        <div className="space-y-6">
          {a.changelog.map((c) => (
            <div key={c.version} className="relative pl-6 border-l border-white/10">
              <span className="absolute -left-[5px] top-1.5 size-2.5 rounded-full bg-violet-400" />
              <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">v{c.version}</span><span className="text-slate-300 text-sm">{c.title}</span><span className="text-[11px] text-slate-500 ml-auto">{c.date}</span></div>
              <ul className="mt-2 space-y-1 text-[13px] text-slate-400 list-disc pl-4">{c.items.map((i, k) => <li key={k}>{i}</li>)}</ul>
            </div>
          ))}
        </div>
      </div>
    </PageShell>
  );
}
