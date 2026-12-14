"use client";
import { memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bot, Brain, Check, CircleDashed, Clock, Copy, Download, Edit3, FileArchive, FileCode2, FilePlus2, FileSearch, Folder, GitBranch, Globe, ListChecks, Loader2, MoreHorizontal, Package, Plug, Puzzle, RefreshCw, Rocket, Send, ShieldQuestion, Square, SquareTerminal, Trash2, ThumbsDown, ThumbsUp, Users, Volume2, X, FolderSearch, Wand2, Save, Play, FileDiff, FileText, Languages, Timer, Coins, CalendarClock } from "lucide-react";
import type { Att, Msg, Part } from "@/lib/types";
import { copyText, cx, downloadBlob, fmtBytes } from "@/lib/client";
import { Markdown, CodeCtx } from "../Markdown";
import { Chevron } from "../ui";
import { msgText } from "@/lib/reduce";

type ToolPart = Extract<Part, { type: "tool" }>;

const TOOL_META: Record<string, { icon: typeof Bot; verb: string; target?: (a: Record<string, string>) => string }> = {
  list_files: { icon: Folder, verb: "List files", target: (a) => a.path || "." },
  read_file: { icon: FileText, verb: "Read file", target: (a) => a.path },
  write_file: { icon: FilePlus2, verb: "Write file", target: (a) => a.path },
  apply_patch: { icon: FileDiff, verb: "Patch file", target: (a) => a.path },
  delete_path: { icon: Trash2, verb: "Delete", target: (a) => a.path },
  move_path: { icon: FileCode2, verb: "Move", target: (a) => `${a.from} → ${a.to}` },
  search_files: { icon: FolderSearch, verb: "Search", target: (a) => a.pattern },
  run_command: { icon: SquareTerminal, verb: "Run", target: (a) => a.command },
  stop_process: { icon: Square, verb: "Stop process", target: (a) => a.pid },
  web_search: { icon: Globe, verb: "Web search", target: (a) => a.query },
  fetch_url: { icon: Globe, verb: "Fetch", target: (a) => a.url },
  update_plan: { icon: ListChecks, verb: "Update plan" },
  load_skill: { icon: Puzzle, verb: "Load skill", target: (a) => "/" + a.name },
  spawn_subagent: { icon: Users, verb: "Sub-agent", target: (a) => `${a.role || "explore"} — ${(a.task || "").slice(0, 80)}` },
  mcp_call: { icon: Plug, verb: "MCP", target: (a) => `${a.server}::${a.tool}` },
  create_archive: { icon: FileArchive, verb: "Create archive", target: (a) => a.name },
  extract_archive: { icon: Package, verb: "Extract", target: (a) => a.path },
  publish_site: { icon: Rocket, verb: "Publish", target: (a) => a.dir },
  save_code_block: { icon: Save, verb: "Save code block", target: (a) => a.path },
};

export function PlanCard({ items }: { items: { text: string; status: string }[] }) {
  const done = items.filter((i) => i.status === "done").length;
  const pct = Math.round((done / Math.max(1, items.length)) * 100);
  return (
    <div className="my-3 rounded-2xl bg-gradient-to-b from-white/[.05] to-white/[.025] ring-1 ring-white/[.08] p-4 fade-up">
      <div className="flex items-center gap-2 mb-2.5">
        <ListChecks className="size-4 text-violet-300" />
        <span className="text-[13px] font-semibold">Plan</span>
        <span className="badge badge-acc ml-1">{done}/{items.length}</span>
        <span className="ml-auto text-xs font-semibold text-slate-300 tabular-nums">{pct}%</span>
      </div>
      <div className="h-2 rounded-full bg-white/[.08] overflow-hidden mb-3.5">
        <div className="h-full rounded-full bg-gradient-to-r from-violet-400 via-sky-400 to-emerald-300 transition-all duration-700 relative" style={{ width: `${pct}%` }}>
          {pct < 100 && <div className="absolute inset-0 shimmer opacity-60" />}
        </div>
      </div>
      <ul className="space-y-1.5">
        {items.map((it, i) => (
          <li key={i} className={cx("flex items-start gap-2.5 text-[13px] leading-snug", it.status === "done" ? "text-slate-500" : it.status === "doing" ? "text-[color:var(--text)]" : "text-slate-300")}>
            <span className="mt-[1px] shrink-0">
              {it.status === "done" ? <span className="size-[18px] rounded-full bg-emerald-400 grid place-items-center"><Check className="size-3 text-emerald-950" strokeWidth={3.5} /></span> : it.status === "doing" ? <Loader2 className="size-[18px] animate-spin text-violet-300" /> : <CircleDashed className="size-[18px] text-slate-600" />}
            </span>
            <span className={cx(it.status === "done" && "line-through decoration-slate-600")}>{it.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ToolCard({ p, running, onApprove }: { p: ToolPart; running: boolean; onApprove: (toolId: string, allow: boolean, always?: boolean) => void }) {
  const meta = TOOL_META[p.name] || { icon: Wand2, verb: p.name };
  const Icon = meta.icon;
  const target = meta.target?.(p.args) || "";
  const isCmd = p.name === "run_command";
  const [open, setOpen] = useState(false);
  const approval = p.meta?.approval as { title: string; diff?: string; kind: string; autoInSec?: number } | null | undefined;
  const isInstall = approval?.kind === "install";
  const isLocal = approval?.kind !== "install" && !!approval && p.meta?.local === true;
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!approval?.autoInSec) {
      setLeft(null);
      return;
    }
    setLeft(approval.autoInSec);
    const t = setInterval(() => setLeft((v) => (v === null ? null : Math.max(0, v - 1))), 1000);
    return () => clearInterval(t);
  }, [approval?.autoInSec, approval?.title]);
  const autoLeft = () => left ?? 0;
  const live = p.status === "running";
  const body = useRef<HTMLPreElement>(null);
  const expanded = open || !!approval;
  const [tall, setTall] = useState(false);
  useEffect(() => {
    if (live && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [p.output, p.meta?.tail, live]);
  const tail = p.meta?.tail as string | undefined;
  const streamed = p.meta?.streamed as number | undefined;
  const content = p.args.content;
  return (
    <div className={cx("my-2 rounded-xl overflow-hidden ring-1 transition fade-up", approval ? (isInstall ? "ring-rose-400/45 bg-rose-400/[.05]" : "ring-amber-400/40 bg-amber-400/[.04]") : p.status === "error" ? "ring-rose-400/25 bg-rose-400/[.03]" : p.status === "denied" ? "ring-slate-500/30 bg-white/[.02]" : "ring-white/[.07] bg-white/[.03]")}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={expanded} className="w-full flex items-center gap-2.5 px-3 h-10 text-left hover:bg-white/[.03]">
        <span className="shrink-0 size-6 rounded-lg grid place-items-center bg-white/[.06]"><Icon className="size-3.5 text-slate-300" /></span>
        <span className="text-[12.5px] font-medium text-slate-200 shrink-0">{meta.verb}</span>
        <span className="text-[12px] text-slate-400 font-mono truncate min-w-0 flex-1">{target}</span>
        {live && streamed ? <span className="text-[10px] text-slate-500 hidden sm:block shrink-0">{fmtBytes(streamed)} written…</span> : null}
        {p.summary && !live && <span className="badge hidden sm:inline-flex shrink-0 max-w-[180px] truncate">{p.summary}</span>}
        {p.ms ? <span className="text-[10px] text-slate-600 hidden md:flex items-center gap-1 shrink-0"><Clock className="size-3" />{p.ms > 1000 ? (p.ms / 1000).toFixed(1) + "s" : p.ms + "ms"}</span> : null}
        <span className="shrink-0">
          {p.status === "running" ? <Loader2 className="size-4 animate-spin text-violet-300" /> : p.status === "done" ? <Check className="size-4 text-emerald-400" /> : p.status === "pending" ? <ShieldQuestion className="size-4 text-amber-300" /> : p.status === "denied" ? <X className="size-4 text-slate-400" /> : <AlertTriangle className="size-4 text-rose-400" />}
        </span>
        <Chevron open={expanded} className="size-3.5 text-slate-500" />
      </button>
      {approval && (
        <div className="px-3 pb-3 pt-1 border-t border-amber-400/15">
          <div className={cx("text-[12.5px] mb-2 flex items-center gap-2", isInstall ? "text-rose-200" : "text-amber-200")}>
            <ShieldQuestion className="size-4" />
            {isInstall ? "Permission needed — this installs packages on this machine:" : isLocal ? "Permission needed — this changes files in your local folder:" : "Permission needed:"} <b className="font-semibold">{approval.title}</b>
            {approval.autoInSec ? <span className="badge badge-warn ml-auto">{autoLeft()}s auto-approve</span> : <span className="badge badge-err ml-auto">waiting for you</span>}
          </div>
          {isInstall && <div className="text-[11.5px] text-rose-200/80 mb-2">Package installs are never auto-approved. Review the command, then choose.</div>}
          {approval.diff && <pre className="term max-h-60 overflow-auto rounded-lg bg-[var(--code-bg)] p-2.5 mb-2.5 text-[color:var(--code-text)]">{approval.diff.split("\n").map((l, i) => <div key={i} className={cx(l.startsWith("+") && "text-emerald-300 bg-emerald-400/10", l.startsWith("- ") && "text-rose-300 bg-rose-400/10", l.startsWith("@@") && "text-sky-300")}>{l || " "}</div>)}</pre>}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ok btn-sm" onClick={() => onApprove(p.id, true)}><Check className="size-3.5" /> {isInstall ? "Allow install" : "Allow"}</button>
            <button className="btn btn-sm" onClick={() => onApprove(p.id, true, true)}>Allow all for this run</button>
            <button className="btn btn-danger btn-sm" onClick={() => onApprove(p.id, false)}><X className="size-3.5" /> Deny</button>
          </div>
        </div>
      )}
      {expanded && !approval && (
        <div className="border-t border-white/[.05]">
          {isCmd && <div className="term px-3 pt-2 text-cyan-300 break-all">$ {p.args.command}</div>}
          {p.name === "write_file" && (content || tail) && (
            <>
              <pre ref={body} className={cx("term overflow-auto px-3 py-2 text-slate-300", !tall && "max-h-72")}>{live && !content ? tail?.replace(/^[\s\S]*?<content>\n?/, "") : content}</pre>
              <CodeSizeToggle tall={tall} onToggle={() => setTall((v) => !v)} lines={((live && !content ? tail : content) || "").split("\n").length} />
            </>
          )}
          {p.name === "apply_patch" && p.args.diff && (
            <>
              <pre ref={body} className={cx("term overflow-auto px-3 py-2", !tall && "max-h-72")}>{p.args.diff.split("\n").map((l, i) => <div key={i} className={cx(l.startsWith("<<<<<<<") || l.startsWith("=======") || l.startsWith(">>>>>>>") ? "text-sky-300" : "text-slate-300")}>{l || " "}</div>)}</pre>
              <CodeSizeToggle tall={tall} onToggle={() => setTall((v) => !v)} lines={p.args.diff.split("\n").length} />
            </>
          )}
          {(p.output && p.name !== "write_file") || (p.name === "write_file" && p.output) ? (
            <>
              <pre ref={isCmd || p.name === "spawn_subagent" ? body : undefined} className={cx("term overflow-auto px-3 py-2", !tall && "max-h-72", p.status === "error" ? "text-rose-300" : "text-slate-400")}>{p.output}</pre>
              <CodeSizeToggle tall={tall} onToggle={() => setTall((v) => !v)} lines={(p.output || "").split("\n").length} />
            </>
          ) : live && !isCmd ? <div className="px-3 py-2 text-xs text-slate-500 flex items-center gap-2"><Loader2 className="size-3 animate-spin" /> working…</div> : null}
        </div>
      )}
    </div>
  );
}

function Think({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  const show = open || live;
  return (
    <div className="my-2 rounded-xl bg-white/[.025] ring-1 ring-white/[.06] overflow-hidden">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={show} className="w-full flex items-center gap-2 px-3 h-9 text-[12px] text-slate-400 hover:text-slate-200">
        <Brain className={cx("size-3.5 text-fuchsia-300", live && "pulse-dot")} />
        {live ? "Thinking…" : "Thought process"}
        {!live && text && <span className="text-[11px] text-slate-500 hidden sm:inline">· {text.trim().split(/\s+/).filter(Boolean).length} words</span>}
        <span className="ml-auto flex items-center gap-1.5 text-[11px] text-slate-500">{show ? "Collapse" : "Expand"}<Chevron open={show} className="size-3.5" /></span>
      </button>
      {show && <div className="px-4 pb-3 text-[12.5px] text-slate-400 whitespace-pre-wrap leading-relaxed max-h-64 overflow-auto">{text.trim()}</div>}
    </div>
  );
}

/** One row inside an overflow menu. */
function MenuItem({ icon: Icon, label, onClick, danger, disabled, close }: { icon: typeof Copy; label: string; onClick: () => void; danger?: boolean; disabled?: boolean; close?: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        onClick();
        close?.();
      }}
      className={cx(
        "w-full text-left px-2.5 py-1.5 rounded-lg text-[12.5px] flex items-center gap-2.5 transition disabled:opacity-40",
        danger ? "text-rose-300 hover:bg-rose-400/12" : "text-slate-300 hover:bg-white/[.07] hover:text-[color:var(--text)]"
      )}
    >
      <Icon className="size-3.5 shrink-0 opacity-80" strokeWidth={2} />
      <span className="truncate">{label}</span>
    </button>
  );
}

/** Live seconds counter for the answer being generated. */
function useElapsed(createdAt: number, active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [active]);
  return active ? Math.max(0, now - createdAt) : 0;
}
const fmtDur = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);

/** Provider + model info, token consumption, generation time and date/time of an answer. */
function MsgMeta({ m, streaming }: { m: Msg; streaming: boolean }) {
  const elapsed = useElapsed(m.createdAt || 0, streaming);
  const tok = (m.usage?.prompt || 0) + (m.usage?.completion || 0);
  const ms = streaming ? elapsed : m.durationMs || 0;
  const when = new Date(m.createdAt || 0);
  const sameDay = new Date().toDateString() === when.toDateString();
  const date = m.createdAt
    ? when.toLocaleString([], { ...(sameDay ? {} : { year: "numeric", month: "short", day: "numeric" }), hour: "2-digit", minute: "2-digit" })
    : "";
  const bits: { icon: typeof Clock; label: string; value: string; detail?: string }[] = [];
  if (tok || m.usage?.estimated)
    bits.push({ icon: Coins, label: m.usage?.estimated ? "Token consumption (estimated — the provider did not report usage)" : "Token consumption", value: `${m.usage?.estimated ? "~" : ""}${tok.toLocaleString()} tokens`, detail: m.usage?.prompt || m.usage?.completion ? `${m.usage.prompt || 0} in · ${m.usage.completion || 0} out` : undefined });
  if (ms) bits.push({ icon: Timer, label: streaming ? "Elapsed time" : "Time consumed", value: streaming ? `${fmtDur(ms)}…` : fmtDur(ms) });
  if (date) bits.push({ icon: CalendarClock, label: "Date & time", value: date });
  if (!bits.length) return null;
  return (
    <span className="ml-auto flex flex-wrap items-center justify-end gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 tabular-nums min-w-0">
      {bits.map((b) => (
        <span key={b.label} title={`${b.label}: ${b.value}${b.detail ? ` (${b.detail})` : ""}`} className="inline-flex items-center gap-1 whitespace-nowrap">
          <b.icon className="size-3" strokeWidth={2} />
          {b.value}
          {b.detail && <span className="hidden lg:inline text-slate-600">({b.detail})</span>}
        </span>
      ))}
    </span>
  );
}

/** Expand/collapse control for long streamed file contents inside a tool card. */
function CodeSizeToggle({ tall, onToggle, lines }: { tall: boolean; onToggle: () => void; lines: number }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={tall} className="w-full h-8 text-[11px] text-slate-400 hover:text-[color:var(--text)] bg-white/[.03] hover:bg-white/[.06] flex items-center justify-center gap-1.5 border-t border-white/[.05] transition-colors" title={tall ? "Collapse code" : "Expand code fully"}>
      <Chevron open={tall} className="size-3.5" />
      {tall ? "Collapse code" : `Expand code${lines ? ` (${lines} lines)` : ""}`}
    </button>
  );
}

const plainOf = (md: string) => md.replace(/```[^\n]*\n/g, "").replace(/```/g, "").replace(/^#{1,6}\s+/gm, "").replace(/[*_`>]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

function AttChips({ atts }: { atts?: Att[] }) {
  if (!atts?.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5 mb-2 justify-end">
      {atts.map((a, i) =>
        a.isImage && a.dataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={a.dataUrl} alt={a.name} title={a.name} className="size-12 rounded-xl object-cover ring-1 ring-white/15 bg-white/[.05]" />
        ) : (
          <span key={i} title={a.name} className="inline-flex items-center gap-1.5 px-2 h-7 rounded-lg bg-white/[.08] text-[11.5px] text-slate-300 max-w-[220px]">
            {a.type === "folder" ? <Folder className="size-3.5" /> : a.isImage ? <FileSearch className="size-3.5" /> : <FileCode2 className="size-3.5" />}
            <span className="truncate">{a.name}</span>
          </span>
        ),
      )}
    </div>
  );
}

const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

interface MV {
  m: Msg;
  i: number;
  tick: number;
  running: boolean;
  isLiveMsg: boolean;
  projectId?: string;
  onEdit: (i: number, text: string) => void;
  onDelete: (i: number) => void;
  onResend: (i: number) => void;
  onRegen: (i: number) => void;
  onContinue: (i: number) => void;
  onApprove: (toolId: string, allow: boolean, always?: boolean) => void;
  onBranch?: (i: number) => void;
  onFeedback?: (i: number, v: "good" | "bad" | null, note?: string) => void;
}

function MessageViewImpl({ m, i, running, isLiveMsg, projectId, onEdit, onDelete, onResend, onRegen, onContinue, onApprove, onBranch, onFeedback }: MV) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const text = msgText(m);
  const streaming = m.status === "streaming";
  const outerCtx = useContext(CodeCtx);
  // Every tool part is a "run" — the counter pulses so code blocks auto-expand when work starts.
  const parts = Array.isArray(m.parts) ? m.parts : [];
  const runPulse = parts.filter((p) => p.type === "tool").length;
  const codeCtx = useMemo(() => ({ ...outerCtx, live: streaming, pulse: runPulse }), [outerCtx, streaming, runPulse]);
  if (m.role === "user") {
    return (
      <div className="group flex flex-col items-end fade-up">
        <AttChips atts={m.attachments} />
        {editing ? (
          <div className="w-full max-w-[92%] sm:max-w-[80%] card p-2">
            <textarea className="input !bg-transparent !shadow-none min-h-[90px]" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { setEditing(false); onEdit(i, draft); } }} />
            <div className="flex justify-end gap-2 p-1">
              <button className="btn btn-sm" onClick={() => setEditing(false)}>Cancel</button>
              <button className="btn btn-primary btn-sm" onClick={() => { setEditing(false); onEdit(i, draft); }}><Send className="size-3.5" /> Save & resend</button>
            </div>
          </div>
        ) : (
          <div className="max-w-[92%] sm:max-w-[80%] rounded-2xl rounded-tr-md px-4 py-2.5 bg-gradient-to-br from-violet-500/25 to-sky-500/15 ring-1 ring-white/10 text-[14.5px] whitespace-pre-wrap break-words leading-relaxed">
            {m.skill && <span className="badge badge-acc mr-2 align-middle">/{m.skill}</span>}
            {text}
          </div>
        )}
        {!editing && (
          <div className="flex gap-0.5 mt-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition max-sm:opacity-100">
            <button className="btn btn-ghost btn-sm btn-icon" title="Copy" aria-label="Copy message" onClick={() => copyText(text)}><Copy className="size-3.5" /></button>
            <button className="btn btn-ghost btn-sm btn-icon" title="Edit" aria-label="Edit message" disabled={running} onClick={() => { setDraft(text); setEditing(true); }}><Edit3 className="size-3.5" /></button>
            <button className="btn btn-ghost btn-sm btn-icon" title="Resend" aria-label="Resend message" disabled={running} onClick={() => onResend(i)}><RefreshCw className="size-3.5" /></button>
            <button className="btn btn-ghost btn-sm btn-icon" title="Branch from here (new chat)" aria-label="Branch from here" disabled={running} onClick={() => onBranch?.(i)}><GitBranch className="size-3.5" /></button>
            <button className="btn btn-ghost btn-sm btn-icon" title="Delete" aria-label="Delete message" disabled={running} onClick={() => onDelete(i)}><Trash2 className="size-3.5" /></button>
          </div>
        )}
      </div>
    );
  }
  const lastIdx = parts.length - 1;
  const speak = () => {
    if (speaking) {
      speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(plainOf(text).slice(0, 8000));
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    speechSynthesis.speak(u);
  };
  const rate = (v: "good" | "bad") => {
    const next = m.feedback === v ? null : v;
    onFeedback?.(i, next, next ? m.feedbackNote : undefined);
    setNoteOpen(next === "bad");
    setNote(m.feedbackNote || "");
  };
  const modelTip = [m.model?.providerName, m.model?.providerId, m.model?.modelId, m.model?.ref].filter(Boolean).join("\n");
  return (
    <div className="group fade-up">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1.5 text-[11px] text-slate-500">
        <span className="size-5 rounded-md grid place-items-center bg-gradient-to-br from-violet-400/30 to-cyan-300/20 shrink-0"><Bot className="size-3.5 text-violet-200" /></span>
        {m.model?.modelId ? (
          <span title={modelTip} className="font-medium text-slate-300 min-w-0 truncate">
            {m.model.label || m.model.modelId}
            <span className="text-slate-500 font-normal"> · {m.model.providerName || m.model.providerId}</span>
          </span>
        ) : <span>Lumivane</span>}
        {m.flags?.agent && <span className="badge badge-acc">agent</span>}
        {m.flags?.web && <span className="badge badge-cy">web</span>}
        {m.flags?.thinking && <span className="badge">thinking</span>}
        <MsgMeta m={m} streaming={streaming} />
      </div>
      <div className="min-w-0">
        <CodeCtx.Provider value={codeCtx}>
          {parts.map((p, k) => {
          if (p.type === "text") return p.text.trim() ? <div key={k} className={cx(streaming && k === lastIdx && "caret")}><Markdown text={p.text} /></div> : null;
          if (p.type === "think") return <Think key={k} text={p.text} live={streaming && k === lastIdx} />;
          if (p.type === "tool") return <ToolCard key={p.id} p={p} running={running} onApprove={onApprove} />;
          if (p.type === "plan") return <PlanCard key={k} items={p.items} />;
          if (p.type === "file")
            return (
              <div key={k} className="my-2">
                <a href={`/api/workspace/${p.projectId || projectId}/download?path=${encodeURIComponent(p.path)}`} className="flex items-center gap-3 p-3 rounded-xl bg-emerald-400/[.06] ring-1 ring-emerald-400/20 hover:bg-emerald-400/10 transition max-w-md">
                  <span className="size-10 rounded-xl bg-emerald-400/15 grid place-items-center"><FileArchive className="size-5 text-emerald-300" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-medium truncate">{p.name}</span><span className="text-[11px] text-slate-400">{p.size ? fmtBytes(p.size) : "file"} · click to download</span></span>
                  <Download className="size-4 text-emerald-300" />
                </a>
                {IMG_EXT.test(p.name) && (p.projectId || projectId) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/workspace/${p.projectId || projectId}/raw/${p.path.split("/").map(encodeURIComponent).join("/")}`} alt={p.name} loading="lazy" className="mt-2 max-h-72 max-w-full rounded-xl ring-1 ring-white/[.08]" />
                )}
              </div>
            );
          return null;
        })}
        </CodeCtx.Provider>
        {streaming && parts.length === 0 && !m.statusText && <div className="flex gap-1.5 py-2"><span className="size-2 rounded-full bg-violet-400 pulse-dot" /><span className="size-2 rounded-full bg-violet-400 pulse-dot [animation-delay:.2s]" /><span className="size-2 rounded-full bg-violet-400 pulse-dot [animation-delay:.4s]" /></div>}
        {streaming && m.statusText && <div className="flex items-center gap-2 text-xs text-amber-200/90 py-1.5"><Loader2 className="size-3.5 animate-spin" />{m.statusText}</div>}
        {m.status === "error" && m.error && (
          <div className="mt-2 rounded-xl bg-rose-400/[.07] ring-1 ring-rose-400/25 p-3 text-[13px] text-rose-200 flex gap-2.5">
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            <div className="min-w-0"><div className="font-semibold mb-0.5">The run stopped with an error</div><div className="text-rose-300/90 whitespace-pre-wrap break-words max-h-40 overflow-auto">{m.error}</div><div className="text-[11px] text-rose-300/60 mt-1">Details are in the Log panel. Your progress is saved — use Continue to resume.</div></div>
          </div>
        )}
        {m.status === "stopped" && <div className="mt-2 text-xs text-slate-500 flex items-center gap-1.5"><Square className="size-3" /> Stopped by you. Progress is saved in the workspace.</div>}
      </div>
      {!streaming && (
        <div className="flex flex-wrap items-center gap-0.5 mt-2 text-slate-500">
          <button
            type="button"
            className={cx("btn btn-ghost btn-sm !px-2", m.feedback === "good" && "text-emerald-400 bg-emerald-400/10")}
            title="Good Response"
            aria-label="Good Response"
            aria-pressed={m.feedback === "good"}
            onClick={() => rate("good")}
          >
            <ThumbsUp className={cx("size-3.5", m.feedback === "good" && "fill-current")} />
            <span className="hidden sm:inline">Good Response</span>
          </button>
          <button
            type="button"
            className={cx("btn btn-ghost btn-sm !px-2", m.feedback === "bad" && "text-rose-400 bg-rose-400/10")}
            title="Bad Response"
            aria-label="Bad Response"
            aria-pressed={m.feedback === "bad"}
            onClick={() => rate("bad")}
          >
            <ThumbsDown className={cx("size-3.5", m.feedback === "bad" && "fill-current")} />
            <span className="hidden sm:inline">Bad Response</span>
          </button>
          <button type="button" className="btn btn-ghost btn-sm btn-icon" title="Copy as plain text" aria-label="Copy as plain text" onClick={() => copyText(plainOf(text), "Copied as text")}><Copy className="size-3.5" /></button>
          <button type="button" className={cx("btn btn-ghost btn-sm btn-icon", speaking && "text-violet-300")} title="Read aloud" aria-label="Read aloud" onClick={speak}>{speaking ? <Square className="size-3.5" /> : <Volume2 className="size-3.5" />}</button>
          <button type="button" className="btn btn-ghost btn-sm btn-icon" title="Regenerate" aria-label="Regenerate response" disabled={running} onClick={() => onRegen(i)}><RefreshCw className="size-3.5" /></button>
          {(m.status === "stopped" || m.status === "error") && <button className="btn btn-sm btn-ok" disabled={running} onClick={() => onContinue(i)}><Play className="size-3.5" /> Continue</button>}
          <button type="button" className="btn btn-ghost btn-sm btn-icon" title="Delete" aria-label="Delete message" disabled={running} onClick={() => onDelete(i)}><Trash2 className="size-3.5" /></button>
          <div className="relative ml-0.5">
            <button type="button" className={cx("btn btn-ghost btn-sm btn-icon", menuOpen && "bg-white/[.08] text-[color:var(--text)]")} title="More actions" aria-label="More actions" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}><MoreHorizontal className="size-3.5" /></button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                <div role="menu" className="absolute left-0 bottom-9 z-40 w-60 card2 p-1.5 shadow-2xl fade-up">
                  <MenuItem icon={Copy} label="Copy as plain text" onClick={() => copyText(plainOf(text), "Copied as text")} close={() => setMenuOpen(false)} />
                  <MenuItem icon={FileText} label="Copy as Markdown" onClick={() => copyText(text, "Copied as Markdown")} close={() => setMenuOpen(false)} />
                  <MenuItem icon={Download} label="Export as .md file" onClick={() => downloadBlob(`lumivane-${new Date(m.createdAt || Date.now()).toISOString().slice(0, 10)}.md`, text, "text/markdown")} close={() => setMenuOpen(false)} />
                  <MenuItem icon={RefreshCw} label="Regenerate response" onClick={() => onRegen(i)} disabled={running} close={() => setMenuOpen(false)} />
                  <MenuItem icon={GitBranch} label="Branch into a new chat" onClick={() => onBranch?.(i)} close={() => setMenuOpen(false)} />
                  <MenuItem icon={Volume2} label={speaking ? "Stop reading" : "Read aloud"} onClick={speak} close={() => setMenuOpen(false)} />
                  <MenuItem icon={Languages} label="Copy translation prompt" onClick={() => copyText(`Translate the following to the user's language, keeping all code, paths and identifiers exact:\n\n${plainOf(text).slice(0, 4000)}`, "Translation prompt copied")} close={() => setMenuOpen(false)} />
                  <div className="my-1 h-px bg-white/[.07]" />
                  <MenuItem icon={Trash2} label="Delete message" danger onClick={() => onDelete(i)} disabled={running} close={() => setMenuOpen(false)} />
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {!streaming && noteOpen && m.feedback && (
        <div className="mt-2 max-w-xl card2 p-3 fade-up">
          <div className="text-[12.5px] font-medium mb-1.5">{m.feedback === "bad" ? "What went wrong with this response?" : "Add a note about this response (optional)"}</div>
          <textarea className="input min-h-[72px] !text-[13px]" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={m.feedback === "bad" ? "e.g. the code is outdated, the answer missed part of the question…" : "What should stay the same?"} />
          <div className="flex justify-end gap-2 mt-2">
            <button type="button" className="btn btn-sm" onClick={() => setNoteOpen(false)}>Skip</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => { onFeedback?.(i, m.feedback ?? null, note.trim() || undefined); setNoteOpen(false); }}>
              <Check className="size-3.5" /> Save note
            </button>
          </div>
        </div>
      )}
      {isLiveMsg && null}
    </div>
  );
}

export const MessageView = memo(MessageViewImpl, (a, b) => a.m === b.m && a.tick === b.tick && a.running === b.running && a.i === b.i && a.projectId === b.projectId);
