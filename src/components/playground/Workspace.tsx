"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Code2, Copy, Download, ExternalLink, Eye, File as FileIcon, FileArchive, FileCode2, FilePlus, FileSearch, FileText, Film, Folder, FolderOpen, FolderPlus, FolderTree, Globe, Image as ImageIcon, Loader2, Package, RefreshCw, Rocket, Save, Search, SquareTerminal, Trash2, Upload, X, Radio, Eraser, CornerDownLeft, ArrowUp, PanelBottomOpen } from "lucide-react";
import { api, copyText, cx, fmtBytes, timeAgo, toast, useIsMobile, useLocal, useResize } from "@/lib/client";
import { monacoLangFor } from "@/lib/codemeta";
import { Modal, PanelButton, Spinner, Tabs } from "../ui";
import { Markdown } from "../Markdown";
import { useTheme } from "@/lib/theme";

const MONACO_DARK = { base: "vs-dark", inherit: true, rules: [], colors: { "editor.background": "#0b0d13", "editorGutter.background": "#0b0d13", "editor.lineHighlightBackground": "#ffffff0a" } } as const;
const MONACO_LIGHT = { base: "vs", inherit: true, rules: [], colors: { "editor.background": "#ffffff", "editorGutter.background": "#ffffff", "editor.lineHighlightBackground": "#0f172a0a", "editor.selectionBackground": "#6d5af533", "editorCursor.foreground": "#6d5af5" } } as const;
const Monaco = dynamic(() => import("@monaco-editor/react"), { ssr: false, loading: () => <div className="h-full grid place-items-center text-slate-500"><Spinner /></div> });

interface Entry {
  name: string;
  path: string;
  dir: boolean;
  size: number;
  mtime: number;
}
interface FileData {
  content: string;
  orig: string;
  binary: boolean;
  size: number;
  mtime: number;
  truncated?: boolean;
}
interface Artifact {
  path: string;
  size: number;
  mtime: number;
  ext: string;
  kind: "code" | "doc" | "image" | "video" | "data" | "other";
  lines?: number;
}

/* ───────── the preview of a file (no build needed) ───────── */
const PREVIEW_HTML = ["html", "htm", "xhtml"];
const PREVIEW_MD = ["md", "markdown", "mdx"];
const PREVIEW_IMG = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "ico"];
const PREVIEW_VID = ["mp4", "webm", "mov", "m4v", "ogv"];
const PREVIEW_AUD = ["mp3", "wav", "ogg", "m4a", "flac"];

/** What can be shown in the preview of a file. */
function previewKindOf(path: string): "html" | "md" | "img" | "vid" | "aud" | "code" {
  const e = path.split(".").pop()?.toLowerCase() || "";
  if (PREVIEW_HTML.includes(e) || e === "svg") return "html";
  if (PREVIEW_MD.includes(e)) return "md";
  if (PREVIEW_IMG.includes(e)) return "img";
  if (PREVIEW_VID.includes(e)) return "vid";
  if (PREVIEW_AUD.includes(e)) return "aud";
  return "code";
}
/** A file that can be previewed on its own (without a build). */
function isPreviewable(path: string) {
  return previewKindOf(path) !== "code";
}
const encPath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

/**
 * The preview of one file: a page in the browser, a note in Markdown, an
 * image, a video, a sound or the code itself. No build and no server needed.
 */
function FilePreview({ projectId, path, reloadKey }: { projectId: string; path: string; reloadKey: number }) {
  const kind = previewKindOf(path);
  const [text, setText] = useState<string | null>(null);
  const raw = `/api/workspace/${projectId}/raw/${encPath(path)}`;
  useEffect(() => {
    if (kind !== "md" && kind !== "code") {
      setText(null);
      return;
    }
    let stop = false;
    setText(null);
    api<{ content: string }>(`/workspace/${projectId}/file?path=${encodeURIComponent(path)}`, { silent: true })
      .then((f) => {
        if (!stop) setText(f.content ?? "");
      })
      .catch(() => {
        if (!stop) setText("");
      });
    return () => {
      stop = true;
    };
  }, [projectId, path, kind, reloadKey]);
  /* The links of a Markdown file point to the files next to it — they are
     rewritten so that they work in the preview too. */
  const md = useMemo(() => {
    const s = text ?? "";
    const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    return s.replace(/(!?\[[^\]]*\]\()([^)\s]+)([^)]*\))/g, (m, pre, src, post) => {
      if (/^(https?:|data:|#|\/)/i.test(src)) return m;
      const rel = src.split("#")[0].split("?")[0];
      if (!rel) return m;
      const abs = (dir ? dir + "/" : "") + rel;
      return `${pre}${raw}/${encPath(abs)}${post}`;
    });
  }, [text, path, raw]);

  if (kind === "html")
    return <iframe key={reloadKey} title={`preview ${path}`} src={raw} className="w-full h-full rounded-xl bg-[#fff] border-0" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups" />;
  if (kind === "img")
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <div className="h-full grid place-items-center p-4 overflow-auto bg-[var(--inset)]"><img key={reloadKey} src={raw} alt={path} className="max-w-full max-h-full" /></div>
    );
  if (kind === "vid")
    return (
      <div className="h-full grid place-items-center p-4 bg-black"><video key={reloadKey} src={raw} controls className="max-w-full max-h-full" /></div>
    );
  if (kind === "aud")
    return (
      <div className="h-full grid place-items-center p-6 bg-[var(--inset)]"><audio key={reloadKey} src={raw} controls className="w-full max-w-xl" /></div>
    );
  if (kind === "md")
    return (
      <div key={reloadKey} className="h-full overflow-auto p-5 bg-[var(--inset)]">
        {text === null ? <div className="grid place-items-center h-full"><Spinner /></div> : <div className="md max-w-none"><Markdown text={md} /></div>}
      </div>
    );
  return (
    <div key={reloadKey} className="h-full overflow-auto p-3 bg-[var(--editor-bg)]">
      {text === null ? <div className="grid place-items-center h-full"><Spinner /></div> : <pre className="text-[12px] leading-relaxed font-mono whitespace-pre-wrap break-words text-slate-300">{text}</pre>}
    </div>
  );
}

/* ───────── ANSI ───────── */
const COL: Record<string, string> = { "30": "#64748b", "31": "#fb7185", "32": "#34d399", "33": "#fbbf24", "34": "#60a5fa", "35": "#c084fc", "36": "#22d3ee", "37": "#e2e8f0", "90": "#64748b", "91": "#fda4af", "92": "#6ee7b7", "93": "#fcd34d", "96": "#67e8f9" };
function ansi(s: string) {
  const out: { t: string; c?: string; b?: boolean }[] = [];
  let c: string | undefined;
  let b = false;
  let last = 0;
  const re = /\x1b\[([0-9;]*)m/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ t: s.slice(last, m.index), c, b });
    for (const code of m[1].split(";")) {
      if (code === "0" || code === "") {
        c = undefined;
        b = false;
      } else if (code === "1") b = true;
      else if (COL[code]) c = COL[code];
    }
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ t: s.slice(last), c, b });
  return out;
}

/* ───────── Terminal ───────── */
function TerminalPanel({ pid, running, onCollapse }: { pid: string; running: boolean; onCollapse: () => void }) {
  const [buf, setBuf] = useState("");
  const [cmd, setCmd] = useState("");
  const hist = useRef<string[]>([]);
  const hi = useRef(-1);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [procs, setProcs] = useState<{ pid: number; cmd: string; ports: number[]; exited?: number | null }[]>([]);
  useEffect(() => {
    let stop = false;
    let from = 0;
    const ac = new AbortController();
    setBuf("");
    (async () => {
      while (!stop) {
        try {
          const res = await fetch(`/api/terminal/${pid}/stream?from=${from}`, { signal: ac.signal });
          const reader = res.body!.getReader();
          const dec = new TextDecoder();
          let b = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            b += dec.decode(value, { stream: true });
            let i;
            let add = "";
            while ((i = b.indexOf("\n\n")) >= 0) {
              const block = b.slice(0, i);
              b = b.slice(i + 2);
              if (block.startsWith("data:")) {
                const j = JSON.parse(block.slice(5));
                from = j.n;
                add += j.t;
              }
            }
            if (add) setBuf((p) => (p + add).slice(-200000));
          }
        } catch {
          if (stop) return;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    })();
    return () => {
      stop = true;
      ac.abort();
    };
  }, [pid]);
  useEffect(() => {
    let stop = false;
    const t = async () => {
      try {
        const p = await api<typeof procs>(`/terminal/${pid}/procs`, { silent: true });
        if (!stop) setProcs(p.filter((x) => x.exited == null));
      } catch { /* ignore */ }
      if (!stop) setTimeout(t, running ? 2000 : 6000);
    };
    void t();
    return () => {
      stop = true;
    };
  }, [pid, running]);
  useEffect(() => {
    if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [buf]);
  const segs = useMemo(() => ansi(buf), [buf]);
  const run = async () => {
    const c = cmd.trim();
    if (!c) return;
    hist.current.unshift(c);
    hi.current = -1;
    setCmd("");
    stick.current = true;
    await api(`/terminal/${pid}/exec`, { method: "POST", body: { command: c } }).catch(() => undefined);
  };
  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--terminal-bg)]">
      <div className="flex items-center gap-2 px-3 h-8 shrink-0 text-[11px] text-slate-400 bg-white/[.025]">
        <SquareTerminal className="size-3.5 text-emerald-300" /> <span className="font-semibold text-slate-300">Terminal</span>
        {running && <span className="flex items-center gap-1 text-emerald-300"><Radio className="size-3 pulse-dot" /> agent live</span>}
        <div className="flex gap-1 ml-2 overflow-x-auto">
          {procs.map((p) => (
            <span key={p.pid} className="badge badge-cy gap-1 shrink-0" title={p.cmd}>
              {p.ports[0] ? `:${p.ports[0]}` : `pid ${p.pid}`}
              <button onClick={() => api(`/terminal/${pid}/kill`, { method: "POST", body: { pid: p.pid } })} className="hover:text-[color:var(--text)]" aria-label={`Stop process ${p.pid}`} title="Stop process"><X className="size-3" /></button>
            </span>
          ))}
        </div>
        <div className="flex-1" />
        <button className="btn btn-ghost btn-sm btn-icon" title="Clear" aria-label="Clear terminal" onClick={() => { setBuf(""); void api(`/terminal/${pid}/clear`, { method: "POST", silent: true }); }}><Eraser className="size-3.5" /></button>
        <button className="btn btn-ghost btn-sm btn-icon" title="Copy output" aria-label="Copy terminal output" onClick={() => copyText(buf.replace(/\x1b\[[0-9;]*m/g, ""))}><Download className="size-3.5 rotate-180" /></button>
        <PanelButton side="bottom" open onClick={onCollapse} label="terminal" className="btn-sm btn-icon" />
      </div>
      <div ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }} className="flex-1 min-h-0 overflow-auto px-3 py-2 term text-[color:var(--term-text)]">
        {segs.length === 0 && <span className="text-slate-600">Terminal ready. Agent commands appear here live. Type a command below.</span>}
        {segs.map((s, i) => <span key={i} style={{ color: s.c, fontWeight: s.b ? 700 : undefined }}>{s.t}</span>)}
      </div>
      <div className="flex items-center gap-2 px-3 h-9 shrink-0 bg-white/[.03]">
        <span className="text-[#6ee7b7] term">$</span>
        <input value={cmd} onChange={(e) => setCmd(e.target.value)} onKeyDown={(e) => {
          if (e.key === "Enter") void run();
          else if (e.key === "ArrowUp") { hi.current = Math.min(hist.current.length - 1, hi.current + 1); setCmd(hist.current[hi.current] || ""); }
          else if (e.key === "ArrowDown") { hi.current = Math.max(-1, hi.current - 1); setCmd(hist.current[hi.current] || ""); }
        }} placeholder="run a command in the workspace…" className="flex-1 bg-transparent outline-none term text-[color:var(--term-text)] placeholder:text-[color:var(--muted)]" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <button className="btn btn-ghost btn-sm btn-icon" onClick={run}><CornerDownLeft className="size-3.5" /></button>
      </div>
    </div>
  );
}

/* ───────── Folder picker ───────── */
export function FolderPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (p: string) => void }) {
  const [cur, setCur] = useState("");
  const [data, setData] = useState<{ path: string; parent: string | null; dirs: string[] } | null>(null);
  const [manual, setManual] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(async (p?: string) => {
    try {
      const r = await api<{ path: string; parent: string | null; dirs: string[] }>(`/fs/browse${p ? `?path=${encodeURIComponent(p)}` : ""}`);
      setData(r);
      setCur(r.path);
      setManual(r.path);
      setErr("");
    } catch (e) {
      setData(null);
      setErr(String((e as Error)?.message || e));
    }
  }, []);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  return (
    <Modal open={open} onClose={onClose} title="Open local project folder" footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!cur} onClick={() => { onPick(cur); onClose(); }}><FolderOpen className="size-4" /> Use this folder</button></>}>
      <p className="text-xs text-slate-400 mb-3">The agent works directly inside the selected folder on the machine running Lumivane. It will ask permission before writing files or running commands.</p>
      <div className="flex gap-2 mb-3">
        <input className="input" value={manual} onChange={(e) => setManual(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load(manual)} placeholder="/path/to/project" />
        <button className="btn" onClick={() => load(manual)}>Go</button>
      </div>
      <div className="card2 max-h-72 overflow-auto p-1.5">
        {data?.parent && <button className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/[.07] text-sm flex items-center gap-2" onClick={() => load(data.parent!)}><ArrowUp className="size-4" /> ..</button>}
        {data?.dirs.map((d) => <button key={d} className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/[.07] text-sm flex items-center gap-2" onClick={() => load(`${data.path}/${d}`.replace("//", "/"))}><Folder className="size-4 text-violet-300" /> {d}</button>)}
        {data && !data.dirs.length && <div className="text-xs text-slate-500 p-3">No sub-folders</div>}
        {!data && !err && <div className="text-xs text-slate-500 p-3"><Spinner className="size-4" /></div>}
      </div>
      {err && <div className="text-xs text-amber-300 mt-2 leading-relaxed">{err}</div>}
      <div className="text-xs text-slate-500 mt-2 font-mono break-all">Selected: {cur}</div>
    </Modal>
  );
}

/* ───────── Workspace ───────── */

/** Where the files of a project live — on this computer, in the cloud or on a connected machine. */
function where(p: { kind: string; machine?: string }): string {
  if (p.kind === "local") return "local folder";
  if (p.kind === "cloud") return "cloud workspace";
  if (p.machine) return `machine: ${p.machine}`;
  return "this computer";
}
export function Workspace({ projectId, chatId, running, tick, followPath, previewPath, onClose, onUpload, onLocal, ensureProject }: {
  projectId: string | null;
  chatId: string | null;
  running: boolean;
  tick: number;
  followPath: string | null;
  onClose: () => void;
  onUpload: (files: File[], paths?: string[]) => void;
  onLocal: (path: string) => void;
  ensureProject: () => Promise<string | null>;
  /** When this changes, the file is shown in the preview. */
  previewPath?: string | null;
}) {
  const [tab, setTab] = useState<"code" | "artifacts" | "preview" | "publish">("code");
  const [termOpen, setTermOpen] = useLocal("term-open", true);
  const { resolved } = useTheme();
  const phone = useIsMobile();
  const [termH, setTermH] = useLocal("term-h", 220);
  const { onDown: dTerm, active: aTerm } = useResize("y", termH, setTermH, 90, 600, true);
  const [picker, setPicker] = useState(false);
  const [showTree, setShowTree] = useLocal("tree-open", true);
  const [stats, setStats] = useState<{ files: number; bytes: number; appRoot?: string; hasNodeModules?: boolean; project: { name: string; dir: string; kind: string; machine?: string } } | null>(null);
  const up = useRef<HTMLInputElement>(null);

  /* ── artifacts (project files as first-class deliverables) ── */
  const [arts, setArts] = useState<Artifact[]>([]);
  const [artQ, setArtQ] = useState("");
  const [artKind, setArtKind] = useState<"all" | Artifact["kind"]>("all");
  const [artBusy, setArtBusy] = useState(false);
  const [codeQ, setCodeQ] = useState("");
  const [codeHits, setCodeHits] = useState<{ results: string[]; files: number; truncated?: boolean } | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const runCodeSearch = useCallback(async (q: string) => {
    if (!projectId || !q.trim()) { setCodeHits(null); return; }
    setCodeBusy(true);
    try {
      const r = await api<{ results: string[]; files: number; truncated?: boolean }>(`/workspace/${projectId}/search?q=${encodeURIComponent(q)}&max=300`, { silent: true });
      setCodeHits(r);
    } catch {
      setCodeHits(null);
    }
    setCodeBusy(false);
  }, [projectId]);
  const loadArts = useCallback(async () => {
    if (!projectId) return;
    setArtBusy(true);
    try {
      const r = await api<{ items: Artifact[] }>(`/workspace/${projectId}/artifacts?limit=300`, { silent: true });
      setArts(r.items || []);
    } catch { /* ignore */ }
    setArtBusy(false);
  }, [projectId]);
  useEffect(() => { if (tab === "artifacts" || tab === "preview") void loadArts(); }, [tab, loadArts, tick]);
  const filteredArts = useMemo(() => {
    const q = artQ.trim().toLowerCase();
    return arts.filter((a) => (!q || a.path.toLowerCase().includes(q)) && (artKind === "all" || a.kind === artKind));
  }, [arts, artQ, artKind]);

  // tree + files
  const [kids, setKids] = useState<Record<string, Entry[]>>({});
  const [exp, setExp] = useState<Set<string>>(new Set([""]));
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, FileData>>({});
  const [follow, setFollow] = useLocal("follow", true);
  const filesRef = useRef(files);
  filesRef.current = files;
  const expRef = useRef(exp);
  expRef.current = exp;

  const loadDir = useCallback(async (p: string) => {
    if (!projectId) return;
    try {
      const e = await api<Entry[]>(`/workspace/${projectId}/tree?path=${encodeURIComponent(p)}`, { silent: true });
      setKids((k) => ({ ...k, [p]: e }));
    } catch { /* ignore */ }
  }, [projectId]);
  const loadFile = useCallback(async (p: string, force = false) => {
    if (!projectId) return;
    try {
      const f = await api<{ content: string; binary: boolean; size: number; mtime: number; truncated?: boolean }>(`/workspace/${projectId}/file?path=${encodeURIComponent(p)}`, { silent: true });
      setFiles((all) => {
        const cur = all[p];
        if (cur && !force && cur.mtime === f.mtime) return all;
        if (cur && cur.content !== cur.orig && !force) return all; // dirty: keep user's edits
        return { ...all, [p]: { ...f, orig: f.content } };
      });
    } catch { /* deleted */ }
  }, [projectId]);
  const refreshAll = useCallback(async () => {
    if (!projectId) return;
    await Promise.all([...expRef.current].map((d) => loadDir(d)));
    await Promise.all(Object.keys(filesRef.current).map((p) => loadFile(p)));
    try {
      setStats(await api(`/workspace/${projectId}/stats`, { silent: true }));
    } catch { /* ignore */ }
  }, [projectId, loadDir, loadFile]);

  useEffect(() => {
    setKids({});
    setTabs([]);
    setActive(null);
    setFiles({});
    setExp(new Set([""]));
    if (projectId) void loadDir("");
    setStats(null);
  }, [projectId, loadDir]);
  useEffect(() => {
    void refreshAll();
  }, [tick, refreshAll]);
  /* When the agent scaffolds into a nested folder, jump straight to the real app root. */
  useEffect(() => {
    const root = stats?.appRoot;
    if (!root || !projectId) return;
    setExp((e) => (e.has(root) ? e : new Set([...e, root])));
    void loadDir(root);
  }, [stats?.appRoot, projectId, loadDir]);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void refreshAll(), 1800);
    return () => clearInterval(t);
  }, [running, refreshAll]);

  const openFile = useCallback((p: string) => {
    setTabs((t) => (t.includes(p) ? t : [...t, p]));
    setActive(p);
    setTab("code");
    void loadFile(p, true);
  }, [loadFile]);
  useEffect(() => {
    if (followPath && follow) {
      openFile(followPath);
      // ensure parents expanded
      const parts = followPath.split("/");
      parts.pop();
      const next = new Set(expRef.current);
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        next.add(acc);
        void loadDir(acc);
      }
      setExp(next);
    }
  }, [followPath, follow, openFile, loadDir]);

  const toggle = (p: string) => {
    const n = new Set(exp);
    if (n.has(p)) n.delete(p);
    else {
      n.add(p);
      void loadDir(p);
    }
    setExp(n);
  };
  const save = async (p: string) => {
    const f = files[p];
    if (!f || !projectId) return;
    await api(`/workspace/${projectId}/file`, { method: "PUT", body: { path: p, content: f.content } });
    setFiles((all) => ({ ...all, [p]: { ...f, orig: f.content } }));
    toast(`Saved ${p}`);
    void loadDir(p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
  };
  const closeTab = (p: string) => {
    setTabs((t) => t.filter((x) => x !== p));
    setFiles((all) => {
      const { [p]: _x, ...rest } = all;
      void _x;
      return rest;
    });
    if (active === p) setActive(tabs.filter((x) => x !== p).at(-1) || null);
  };
  const newFile = async () => {
    const name = window.prompt("New file path (relative):", "untitled.txt");
    if (!name || !projectId) return;
    await api(`/workspace/${projectId}/file`, { method: "PUT", body: { path: name, content: "" } });
    void refreshAll();
    openFile(name);
  };
  const newFolder = async () => {
    const name = window.prompt("New folder path:", "src");
    if (!name || !projectId) return;
    await api(`/workspace/${projectId}/mkdir`, { method: "POST", body: { path: name } });
    void refreshAll();
  };
  const del = async (p: string) => {
    if (!projectId || !window.confirm(`Delete ${p}?`)) return;
    await api(`/workspace/${projectId}/file?path=${encodeURIComponent(p)}`, { method: "DELETE" });
    closeTab(p);
    void refreshAll();
  };

  const Tree = ({ dir, depth }: { dir: string; depth: number }) => (
    <>
      {(kids[dir] || []).map((e) => (
        <div key={e.path}>
          <div onClick={() => (e.dir ? toggle(e.path) : openFile(e.path))} style={{ paddingLeft: 8 + depth * 12 }} className={cx("group flex items-center gap-1.5 h-[26px] pr-1 rounded-md cursor-pointer text-[12.5px] hover:bg-white/[.06]", active === e.path && "bg-violet-500/20 text-[color:var(--on-tint)]", e.name === "node_modules" && "text-slate-500")}>
            {e.dir ? (exp.has(e.path) ? <FolderOpen className="size-3.5 shrink-0 text-slate-500" strokeWidth={2.1} /> : <Folder className="size-3.5 shrink-0 text-slate-500" strokeWidth={2.1} />) : <span className="w-3.5 shrink-0" />}
            {e.dir ? <Folder className="size-3.5 shrink-0 text-violet-300" /> : <FileIcon className="size-3.5 shrink-0 text-slate-400" />}
            <span className="truncate flex-1">{e.name}</span>
            <button className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-slate-500 hover:text-rose-300 p-1 rounded" aria-label={`Delete ${e.name}`} title="Delete" onClick={(ev) => { ev.stopPropagation(); void del(e.path); }}><Trash2 className="size-3" /></button>
          </div>
          {e.dir && exp.has(e.path) && <Tree dir={e.path} depth={depth + 1} />}
        </div>
      ))}
    </>
  );

  // preview
  const [pvMode, setPvMode] = useState<"static" | "server">("static");
  const [pvPath, setPvPath] = useState("index.html");
  const [pvPort, setPvPort] = useState("");
  const [pvKey, setPvKey] = useState(0);
  const [ports, setPorts] = useState<number[]>([]);
  useEffect(() => {
    if (!projectId || tab !== "preview") return;
    let stop = false;
    const t = async () => {
      try {
        const p = await api<{ ports: number[]; exited?: number | null }[]>(`/terminal/${projectId}/procs`, { silent: true });
        const ps = [...new Set(p.filter((x) => x.exited == null).flatMap((x) => x.ports))];
        if (!stop) {
          setPorts(ps);
          if (ps.length && !pvPort) {
            setPvPort(String(ps[0]));
            setPvMode("server");
          }
        }
      } catch { /* ignore */ }
      if (!stop) setTimeout(t, 3000);
    };
    void t();
    return () => {
      stop = true;
    };
  }, [projectId, tab, pvPort]);
  useEffect(() => {
    if (tab === "preview" && running) {
      const t = setTimeout(() => setPvKey((k) => k + 1), 1200);
      return () => clearTimeout(t);
    }
  }, [tick, tab, running]);
  const pvUrl = !projectId ? "" : pvMode === "server" && pvPort ? `/api/proxy/${pvPort}/` : `/api/workspace/${projectId}/raw/${encPath(pvPath)}`;
  /* The files of the workspace that can be previewed on their own. */
  const pvFiles = useMemo(() => arts.map((a) => a.path).filter(isPreviewable), [arts]);
  /* When the preview opens, a file that exists is shown — index.html first. */
  useEffect(() => {
    if (tab !== "preview" || pvMode !== "static" || !pvFiles.length) return;
    if (pvFiles.includes(pvPath)) return;
    const idx = pvFiles.find((p) => /(^|\/)index\.html?$/i.test(p));
    setPvPath(idx || pvFiles[0]);
  }, [tab, pvMode, pvFiles, pvPath]);
  /* A file that was just saved (from the chat) is shown in the preview. */
  useEffect(() => {
    if (!previewPath) return;
    setPvPath(previewPath);
    setPvMode("static");
    setTab("preview");
  }, [previewPath]);

  // publish
  const [pubDir, setPubDir] = useState("");
  const [pubUrl, setPubUrl] = useState("");
  const [published, setPublished] = useState<{ slug: string; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const loadPub = useCallback(async () => setPublished(await api("/published", { silent: true }).catch(() => [])), []);
  useEffect(() => {
    if (tab === "publish") void loadPub();
  }, [tab, loadPub]);
  const doPublish = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const r = await api<{ url: string }>(`/workspace/${projectId}/publish`, { method: "POST", body: { dir: pubDir } });
      setPubUrl(r.url);
      toast("Published!");
      void loadPub();
    } finally {
      setBusy(false);
    }
  };

  const f = active ? files[active] : null;
  const dirty = (p: string) => files[p] && files[p].content !== files[p].orig;
  const ext = active?.split(".").pop()?.toLowerCase() || "";
  const isImg = ["png", "jpg", "jpeg", "gif", "webp", "svg", "ico"].includes(ext);

  return (
    <div className="h-full flex flex-col bg-[var(--panel)] min-w-0">
      <div className="flex items-center gap-2 px-3 h-12 shrink-0 shadow-[0_1px_0_var(--line)]">
        {/* Phones only: here the workspace is a full-height sheet, so it needs its own close button. */}
        {phone && <button className="btn btn-ghost btn-sm btn-icon" aria-label="Close workspace" title="Close workspace" onClick={onClose}><X className="size-4" /></button>}
        <Tabs value={tab} onChange={setTab} tabs={[{ id: "code", label: <><Code2 className="size-3.5" />Code</> }, { id: "artifacts", label: <><Package className="size-3.5" />Artifacts</> }, { id: "preview", label: <><Globe className="size-3.5" />Preview</> }, { id: "publish", label: <><Rocket className="size-3.5" />Publish</> }]} />
        <div className="flex-1 min-w-0 text-[11px] text-slate-500 truncate text-right hidden lg:block" title={stats?.project.dir}>
          {stats ? <>{where(stats.project)} · {stats.project.name} · {stats.files} files · {fmtBytes(stats.bytes)}{stats.hasNodeModules ? " · node_modules ✓" : ""}</> : projectId ? "" : "no project yet"}
        </div>
        <div className="flex-1 lg:hidden" />
        <button className="btn btn-ghost btn-sm btn-icon" title="Refresh" aria-label="Refresh workspace" onClick={() => { void refreshAll(); setPvKey((k) => k + 1); }}><RefreshCw className="size-3.5" /></button>
        <button className="btn btn-ghost btn-sm btn-icon" title="Upload files / archives" aria-label="Upload files or archives" onClick={async () => { await ensureProject(); up.current?.click(); }}><Upload className="size-3.5" /></button>
        <input ref={up} type="file" multiple hidden onChange={(e) => { if (e.target.files) onUpload([...e.target.files]); e.target.value = ""; }} />
        <button className="btn btn-ghost btn-sm btn-icon" title="Open local folder" aria-label="Open local folder" onClick={() => setPicker(true)}><FolderOpen className="size-3.5" /></button>
        {projectId && <a className="btn btn-ghost btn-sm btn-icon" title="Download project as zip" aria-label="Download project as zip" href={`/api/workspace/${projectId}/download`}><Download className="size-3.5" /></a>}
        {projectId && (
          <button
            className="btn btn-ghost btn-sm btn-icon hover:text-rose-300"
            title={stats?.project.kind === "local" ? "Unlink this local folder (your files are kept)" : "Delete this workspace and everything in it"}
            aria-label={stats?.project.kind === "local" ? "Unlink local folder" : "Delete workspace"}
            onClick={async () => {
              const kind = stats?.project.kind;
              const msg = kind === "local"
                ? "Unlink this local folder from Lumivane?\n\nYour files stay exactly where they are — only the link and the running processes are removed."
                : "Delete this workspace?\n\nEvery file the agent created inside it is erased permanently, and any server it started is stopped.";
              if (!window.confirm(msg)) return;
              try {
                const r = await api<{ files?: number; bytes?: number; killed?: number }>(`/projects/${projectId}`, { method: "DELETE" });
                toast(kind === "local" ? "Local folder unlinked — your files were kept" : `Workspace deleted · ${r?.files ?? 0} file(s) removed${r?.killed ? ` · ${r.killed} process(es) stopped` : ""}`);
                onClose();
              } catch {
                toast("Could not delete the workspace", "err");
              }
            }}
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
      </div>

      {!projectId ? (
        <div className="flex-1 grid place-items-center p-8 text-center">
          <div>
            <div className="size-16 rounded-2xl bg-gradient-to-br from-violet-500/20 to-cyan-400/10 grid place-items-center mx-auto mb-4"><FolderTree className="size-8 text-violet-300" /></div>
            <div className="font-semibold mb-1">Workspace</div>
            <p className="text-sm text-slate-400 max-w-xs mb-4">Each chat gets its own workspace folder where the agent builds, installs, runs and tests. It opens here live when the agent starts working.</p>
            <div className="flex gap-2 justify-center flex-wrap">
              <button className="btn btn-primary" onClick={() => ensureProject()}>Create workspace</button>
              <button className="btn" onClick={() => setPicker(true)}><FolderOpen className="size-4" /> Open local folder</button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 min-h-0 flex flex-col">
            {tab === "code" && (
              <div className="flex-1 min-h-0 flex relative">
                {showTree && (
                  <div className="w-[210px] shrink-0 flex flex-col shadow-[1px_0_0_var(--line)] max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-20 max-md:bg-[var(--panel)]">
                    <div className="flex items-center gap-1 px-2 h-9 shrink-0 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                      Files
                      <div className="flex-1" />
                      <button className="btn btn-ghost btn-sm btn-icon" title="New file" onClick={newFile}><FilePlus className="size-3.5" /></button>
                      <button className="btn btn-ghost btn-sm btn-icon" title="New folder" onClick={newFolder}><FolderPlus className="size-3.5" /></button>
                    </div>
                    {stats?.appRoot && (
                      <button onClick={() => { setExp((e) => new Set([...e, stats.appRoot!])); void loadDir(stats.appRoot!); }} title="The agent scaffolded the app in a subfolder — jump to it" className="mx-1 mb-1 flex items-center gap-1 px-2 h-6 rounded-md bg-violet-500/15 text-[10.5px] text-violet-200 hover:bg-violet-500/25 truncate">
                        <FolderTree className="size-3" /> app: {stats.appRoot}
                      </button>
                    )}
                    <div className="flex-1 overflow-auto px-1 pb-2">
                      <Tree dir="" depth={0} />
                      {kids[""] && !kids[""].length && <div className="text-xs text-slate-600 p-3">Empty workspace. Files created by the agent appear here live.</div>}
                      {stats?.project.kind === "cloud" && !stats.project.machine && (
                        <div className="m-1.5 p-2.5 rounded-lg border border-amber-500/25 bg-amber-500/[.07] text-[11px] leading-relaxed text-amber-200/90">
                          This deployment keeps the files in the cloud. Commands run in a short-lived container, so installed
                          packages and running servers do not survive. For a real build, start the <b>local connector</b> in
                          Settings → Local connector on your computer.
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <div className="flex-1 min-w-0 flex flex-col">
                  <div className="flex items-center h-9 shrink-0 overflow-x-auto bg-white/[.02]">
                    <button className="btn btn-ghost btn-sm btn-icon mx-1" onClick={() => setShowTree(!showTree)} title="Toggle file tree" aria-label="Toggle file tree" aria-expanded={showTree}><FolderTree className="size-3.5" /></button>
                    {tabs.map((p) => (
                      <div key={p} onClick={() => setActive(p)} className={cx("group flex items-center gap-1.5 px-3 h-9 text-[12px] cursor-pointer shrink-0 border-b-2", active === p ? "border-violet-400 text-[color:var(--text)] bg-white/[.04]" : "border-transparent text-slate-400 hover:text-slate-200")}>
                        {p.split("/").pop()}
                        {dirty(p) ? <span className="size-1.5 rounded-full bg-amber-300" /> : null}
                        <button onClick={(e) => { e.stopPropagation(); closeTab(p); }} aria-label={`Close tab ${p.split("/").pop()}`} title="Close tab" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[color:var(--text)] p-1 rounded"><X className="size-3" /></button>
                      </div>
                    ))}
                    <div className="flex-1" />
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-500 px-2 shrink-0 cursor-pointer"><input type="checkbox" className="chk" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow agent</label>
                    {active && f && isPreviewable(active) && (
                      <button className="btn btn-ghost btn-sm mr-1" title={`Preview ${active}`} onClick={() => { setPvPath(active); setPvMode("static"); setTab("preview"); }}>
                        <Eye className="size-3.5" /> Preview
                      </button>
                    )}
                    {active && f && dirty(active) && <button className="btn btn-primary btn-sm mr-2" onClick={() => save(active)}><Save className="size-3.5" /> Save</button>}
                  </div>
                  <div className="flex-1 min-h-0 relative">
                    {!active || !f ? (
                      <div className="h-full grid place-items-center text-sm text-slate-500">{active ? <Spinner /> : "Select a file to view or edit"}</div>
                    ) : f.binary ? (
                      isImg ? /* eslint-disable-next-line @next/next/no-img-element */ <div className="h-full grid place-items-center p-6 overflow-auto"><img src={`/api/workspace/${projectId}/raw/${active}`} alt={active} className="max-w-full max-h-full" /></div> : <div className="h-full grid place-items-center text-sm text-slate-500">Binary file · {fmtBytes(f.size)} · <a className="underline ml-1" href={`/api/workspace/${projectId}/download?path=${encodeURIComponent(active)}`}>download</a></div>
                    ) : isImg ? (
                      /* eslint-disable-next-line @next/next/no-img-element */ <div className="h-full grid place-items-center p-6 overflow-auto bg-[var(--editor-bg)]"><img src={`/api/workspace/${projectId}/raw/${active}`} alt={active} className="max-w-full max-h-full" /></div>
                    ) : (
                      <Monaco
                        height="100%"
                        theme={resolved === "light" ? "lumivane-light" : "lumivane"}
                        path={`${projectId}/${active}`}
                        language={monacoLangFor(active)}
                        value={f.content}
                        beforeMount={(m) => {
                          m.editor.defineTheme("lumivane", MONACO_DARK);
                          m.editor.defineTheme("lumivane-light", MONACO_LIGHT);
                        }}
                        onMount={(ed, m) => ed.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.KeyS, () => void save(active))}
                        onChange={(v) => setFiles((all) => (all[active] ? { ...all, [active]: { ...all[active], content: v ?? "" } } : all))}
                        options={{ minimap: { enabled: false }, fontSize: 13, automaticLayout: true, scrollBeyondLastLine: false, wordWrap: "on", padding: { top: 10 }, smoothScrolling: true, fontLigatures: true, renderLineHighlight: "line", readOnly: f.truncated }}
                      />
                    )}
                    {running && active && <div className="absolute top-2 right-4 badge badge-ok gap-1.5 z-10"><Radio className="size-3 pulse-dot" /> live sync</div>}
                  </div>
                </div>
              </div>
            )}
            {tab === "artifacts" && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex items-center gap-2 p-2 shrink-0 border-b border-white/[.06]">
                  <div className="relative flex-1 min-w-0">
                    <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input className="input !h-8 !pl-7 !text-xs" placeholder="Search project files…" value={artQ} onChange={(e) => setArtQ(e.target.value)} />
                  </div>
                  <div className="flex gap-1">
                    {(["all", "code", "doc", "image", "video", "data"] as const).map((k) => (
                      <button key={k} onClick={() => setArtKind(k)} className={cx("px-2 h-7 rounded-lg text-[11px] capitalize", artKind === k ? "bg-violet-500/25 text-[color:var(--on-tint)] ring-1 ring-violet-400/40" : "bg-white/[.05] text-slate-400 hover:text-[color:var(--text)]")}>{k}</button>
                    ))}
                  </div>
                  <button className="btn btn-ghost btn-sm btn-icon" title="Refresh artifacts" onClick={() => void loadArts()}>{artBusy ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}</button>
                </div>
                <div className="shrink-0 px-2 py-1.5 border-b border-white/[.06] flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <FileSearch className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input className="input !h-7 !pl-7 !text-[11.5px]" placeholder="Search inside file contents…" value={codeQ} onChange={(e) => { setCodeQ(e.target.value); void runCodeSearch(e.target.value); }} />
                  </div>
                  {codeBusy && <Loader2 className="size-3.5 animate-spin text-slate-500" />}
                  {codeHits && !codeBusy && <span className="text-[10.5px] text-slate-500 shrink-0">{codeHits.files} file(s){codeHits.truncated ? "+" : ""}</span>}
                </div>
                {codeHits && codeHits.results.length > 0 && (
                  <div className="shrink-0 max-h-56 overflow-auto border-b border-white/[.06] bg-[var(--inset)]">
                    {codeHits.results.map((h, i) => {
                      const m = /^([^:]+):(\d+):\s?(.*)$/.exec(h);
                      if (!m) return null;
                      return (
                        <button key={i} onClick={() => openFile(m[1])} className="w-full text-left px-3 py-1 hover:bg-white/[.06] flex items-start gap-2 text-[11.5px]">
                          <span className="text-violet-300 shrink-0 font-mono">{m[1].split("/").pop()}:{m[2]}</span>
                          <span className="text-slate-400 truncate font-mono">{m[3]}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="flex-1 overflow-auto p-2 space-y-1">
                  {filteredArts.length === 0 && <div className="text-xs text-slate-500 p-6 text-center">{artBusy ? "Scanning project…" : "No artifacts yet. Files the agent creates show up here automatically."}</div>}
                  {filteredArts.map((a) => (
                    <div key={a.path} className="card2 p-2.5 flex items-center gap-2.5 group hover:bg-white/[.06] transition">
                      <div className={cx("size-8 rounded-lg grid place-items-center shrink-0", a.kind === "code" ? "bg-sky-500/15 text-sky-300" : a.kind === "doc" ? "bg-violet-500/15 text-violet-300" : a.kind === "image" ? "bg-emerald-500/15 text-emerald-300" : a.kind === "video" ? "bg-rose-500/15 text-rose-300" : "bg-white/[.06] text-slate-400")}>
                        {a.kind === "code" ? <FileCode2 className="size-4" /> : a.kind === "doc" ? <FileText className="size-4" /> : a.kind === "image" ? <ImageIcon className="size-4" /> : a.kind === "video" ? <Film className="size-4" /> : <FileArchive className="size-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-medium truncate" title={a.path}>{a.path.split("/").pop()}</div>
                        <div className="text-[10.5px] text-slate-500 truncate" title={a.path}>{a.path.includes("/") ? a.path.slice(0, a.path.lastIndexOf("/")) : "·"} · {fmtBytes(a.size)}{a.lines ? ` · ${a.lines} lines` : ""} · {timeAgo(a.mtime)}</div>
                      </div>
                      <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition">
                        <button className="btn btn-ghost btn-sm btn-icon" title="Open in editor" onClick={() => openFile(a.path)}><Code2 className="size-3.5" /></button>
                        {isPreviewable(a.path) && (
                          <button className="btn btn-ghost btn-sm btn-icon" title={`Preview ${a.path}`} onClick={() => { setPvPath(a.path); setPvMode("static"); setTab("preview"); }}><Eye className="size-3.5" /></button>
                        )}
                        {a.kind === "image" && <a className="btn btn-ghost btn-sm btn-icon" title="Open image" href={`/api/workspace/${projectId}/raw/${a.path}`} target="_blank"><Eye className="size-3.5" /></a>}
                        <a className="btn btn-ghost btn-sm btn-icon" title="Download" href={`/api/workspace/${projectId}/download?path=${encodeURIComponent(a.path)}`}><Download className="size-3.5" /></a>
                        <button className="btn btn-ghost btn-sm btn-icon" title="Copy path" onClick={() => copyText(a.path)}><Copy className="size-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
                {filteredArts.length > 0 && (
                  <div className="shrink-0 px-3 py-1.5 text-[10.5px] text-slate-500 border-t border-white/[.06] flex items-center gap-3">
                    <span>{filteredArts.length} of {arts.length} files</span>
                    <span>total {fmtBytes(filteredArts.reduce((s, a) => s + a.size, 0))}</span>
                    <div className="flex-1" />
                    <a className="btn btn-ghost btn-sm" href={`/api/workspace/${projectId}/download`}><Download className="size-3.5" /> Download project (.zip)</a>
                  </div>
                )}
              </div>
            )}
            {tab === "preview" && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="flex flex-wrap items-center gap-2 p-2 shrink-0">
                  <Tabs value={pvMode} onChange={setPvMode} tabs={[{ id: "static", label: "File" }, { id: "server", label: "Dev server" }]} />
                  {pvMode === "static" ? (
                    <>
                      <select className="input !h-8 !w-auto max-w-[240px] text-xs" value={pvFiles.includes(pvPath) ? pvPath : pvPath} onChange={(e) => setPvPath(e.target.value)}>
                        {pvFiles.length === 0 && <option value="">no files yet</option>}
                        {pvFiles.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                      <input className="input !h-8 flex-1 min-w-[120px] !text-xs" value={pvPath} onChange={(e) => setPvPath(e.target.value)} placeholder="index.html, notes.md, out/index.html" />
                    </>
                  ) : (
                    <>
                      <input className="input !h-8 w-24" value={pvPort} onChange={(e) => setPvPort(e.target.value.replace(/\D/g, ""))} placeholder="port" />
                      {ports.map((p) => <button key={p} className={cx("badge cursor-pointer", String(p) === pvPort && "badge-acc")} onClick={() => setPvPort(String(p))}>:{p}</button>)}
                      <span className="flex-1" />
                    </>
                  )}
                  <button className="btn btn-sm btn-icon" title="Reload preview" aria-label="Reload preview" onClick={() => setPvKey((k) => k + 1)}><RefreshCw className="size-3.5" /></button>
                  {pvMode === "static" && pvPath && <a className="btn btn-sm btn-icon" title="Open preview in a new tab" aria-label="Open preview in a new tab" href={`/api/workspace/${projectId}/raw/${encPath(pvPath)}`} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /></a>}
                </div>
                <div className="flex-1 min-h-0 p-2 pt-0">
                  {pvMode === "server" ? (
                    <iframe key={pvKey} src={pvUrl} title="preview" className="w-full h-full rounded-xl bg-[#fff]" sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups" />
                  ) : pvPath ? (
                    <FilePreview projectId={projectId} path={pvPath} reloadKey={pvKey} />
                  ) : (
                    <div className="h-full grid place-items-center text-sm text-slate-500 p-6 text-center">
                      <div>
                        <Eye className="size-6 mx-auto mb-2 opacity-40" />
                        Pick a file to preview it — a page, a note in Markdown, an image or a video. No build needed.
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
            {tab === "publish" && (
              <div className="flex-1 overflow-auto p-5 space-y-5">
                <div>
                  <div className="font-semibold mb-1 flex items-center gap-2"><Rocket className="size-4 text-violet-300" /> Publish a live preview</div>
                  <p className="text-xs text-slate-400 mb-3">Publishes a static folder (must contain <code>index.html</code>) to a shareable URL served by this app. For Next.js use <code>output: &quot;export&quot;</code> and publish <code>out</code>. Ask the agent: “build and publish this”.</p>
                  <div className="flex gap-2">
                    <input className="input" value={pubDir} onChange={(e) => setPubDir(e.target.value)} placeholder="folder to publish (empty = project root; e.g. out, dist)" />
                    <button className="btn btn-primary" disabled={busy} onClick={doPublish}>{busy ? <Spinner /> : <Rocket className="size-4" />} Publish</button>
                  </div>
                  {pubUrl && (
                    <div className="mt-3 card2 p-3 flex items-center gap-2 text-sm">
                      <Globe className="size-4 text-emerald-300" /> <span className="font-mono truncate flex-1">{typeof window !== "undefined" ? location.origin : ""}{pubUrl}</span>
                      <button className="btn btn-sm" onClick={() => copyText(location.origin + pubUrl)}>Copy</button>
                      <a className="btn btn-sm btn-primary" href={pubUrl} target="_blank" rel="noreferrer">Open</a>
                    </div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">Published sites</div>
                  {published.length === 0 && <div className="text-xs text-slate-500">Nothing published yet.</div>}
                  {published.map((p) => (
                    <div key={p.slug} className="card2 p-2.5 mb-2 flex items-center gap-2 text-sm"><Globe className="size-4 text-slate-400" /><span className="font-mono flex-1 truncate">{p.url}</span><a className="btn btn-sm" href={p.url} target="_blank" rel="noreferrer">Open</a><button className="btn btn-sm btn-danger" onClick={async () => { await api(`/published/${p.slug}`, { method: "DELETE" }); void loadPub(); }}>Unpublish</button></div>
                  ))}
                </div>
              </div>
            )}
          </div>
          {/* terminal */}
          <div className="relative shrink-0" style={{ height: termOpen ? termH : 34 }}>
            {termOpen && <div onPointerDown={dTerm} className={cx("absolute -top-1 inset-x-0 h-2 z-20 resize-v grip-h", aTerm && "active")} />}
            {termOpen ? (
              <TerminalPanel pid={projectId} running={running} onCollapse={() => setTermOpen(false)} />
            ) : (
              <button type="button" onClick={() => setTermOpen(true)} aria-label="Expand terminal" title="Expand terminal" className="w-full h-full flex items-center gap-2 px-3 text-[11px] text-slate-400 bg-[var(--terminal-bg)] hover:text-[color:var(--text)]">
                <SquareTerminal className="size-3.5 text-emerald-300" /> Terminal
                {running && <Loader2 className="size-3 animate-spin text-emerald-300" />}
                <span className="ml-auto"><PanelBottomOpen className="size-3.5" strokeWidth={2.1} /></span>
              </button>
            )}
          </div>
        </>
      )}
      <FolderPicker open={picker} onClose={() => setPicker(false)} onPick={onLocal} />
    </div>
  );
}
