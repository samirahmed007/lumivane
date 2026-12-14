"use client";
import { ArrowDown, ArrowUp, Code2, Copy, Download, Edit3, FileText, MessageSquarePlus, Pin, PinOff, Search, Trash2, X, Workflow, Globe, Brain, History, ChevronUp, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, bus, cx, timeAgo, toast, useApi, useIsMobile, useLocal, useResize, downloadBlob, copyText, takePrefill } from "@/lib/client";
import { applyEv } from "@/lib/reduce";
import type { Chat, Ev, Msg, Part, Project, Skill } from "@/lib/types";
import { CodeCtx } from "../Markdown";
import { ModelPicker } from "../ModelPicker";
import { Logo, PanelButton } from "../ui";
import { Composer, type Flags, type PendingAtt } from "../playground/Composer";
import { MessageView } from "../playground/Messages";
import { FolderPicker, Workspace } from "../playground/Workspace";

interface ChatSummary {
  id: string;
  title: string;
  updatedAt: number;
  pinned?: boolean;
  count: number;
  running?: boolean;
  projectId?: string;
}

async function readEvents(runId: string, from: number, onEv: (e: Ev) => void, signal: AbortSignal): Promise<"end" | "lost"> {
  let n = from;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (signal.aborted) return "lost";
    try {
      const res = await fetch(`/api/runs/${runId}/events?from=${n}`, { signal });
      if (!res.ok || !res.body) return "lost";
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (!block.startsWith("data:")) continue;
          const ev = JSON.parse(block.slice(5)) as Ev;
          n++;
          onEv(ev);
          if (ev.t === "end") return "end";
        }
      }
    } catch {
      if (signal.aborted) return "lost";
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  return "lost";
}

const SUGGESTIONS = [
  { icon: Workflow, t: "Build a full-stack Next.js dashboard and run it in the workspace", agent: true },
  { icon: Code2, t: "Write a Python script that renames photos by EXIF date, with tests", agent: true },
  { icon: Globe, t: "What are the most important AI news this week?", web: true },
  { icon: Brain, t: "Explain how transformers work, with a step-by-step intuition", thinking: true },
];

/** A message that comes from an import can have only plain text — the parts
 *  are made here, so the view never breaks. */
function withParts(list: Msg[] | undefined): Msg[] {
  return (list || []).map((m) => {
    if (Array.isArray(m.parts)) return m;
    const text = typeof (m as unknown as { content?: unknown }).content === "string" ? String((m as unknown as { content?: string }).content) : "";
    return { ...m, id: m.id || `m_${Math.random().toString(36).slice(2, 10)}`, createdAt: m.createdAt || Date.now(), parts: text ? [{ type: "text", text } as Part] : [] };
  });
}

export default function Playground() {
  const mobile = useIsMobile();
  const [histOpen, setHistOpen] = useLocal("hist-open", true);
  const [histM, setHistM] = useState(false);
  const [hw, setHw] = useLocal("hist-w", 288);
  const [wsOpen, setWsOpen] = useState(false);
  const [ww, setWw] = useLocal("ws-w", 640);
  const { onDown: dHist, active: aHist } = useResize("x", hw, setHw, 220, 900);
  const { onDown: dWs, active: aWs } = useResize("x", ww, setWw, 340, 1400, true);
  const chats = useApi<ChatSummary[]>("/chats");
  const skills = useApi<Skill[]>("/skills");
  const [q, setQ] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [rename, setRename] = useState("");

  const [chatId, setChatId] = useState<string | null>(null);
  const chatIdRef = useRef<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const msgsRef = useRef<Msg[]>([]);
  msgsRef.current = msgs;
  const [title, setTitle] = useState("New chat");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const runRef = useRef<{ id: string; msg: Msg | null; ac: AbortController | null }>({ id: "", msg: null, ac: null });
  const [tick, setTick] = useState(0);
  const [fsTick, setFsTick] = useState(0);
  const [followPath, setFollowPath] = useState<string | null>(null);
  /* The file that is shown in the preview of the workspace. */
  const [pvTarget, setPvTarget] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [atts, setAtts] = useState<PendingAtt[]>([]);
  const [flags, setFlags] = useLocal<Flags>("flags", { thinking: false, web: false, agent: false });
  const [ref, setRef] = useState("auto");
  const [activeSkills, setActiveSkills] = useState<string[]>([]);
  const [picker, setPicker] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [find, setFind] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const wsOpenRef = useRef(false);
  wsOpenRef.current = wsOpen;

  /* ── in-conversation search ── */
  const matches = useMemo(() => {
    const needle = find.trim().toLowerCase();
    if (!needle) return [] as number[];
    const out: number[] = [];
    msgs.forEach((m, i) => {
      if (m.hidden) return;
      const t = m.parts.map((p) => (p.type === "text" ? p.text : p.type === "think" ? p.text : "")).join("\n").toLowerCase();
      if (t.includes(needle)) out.push(i);
    });
    return out;
  }, [msgs, find]);
  useEffect(() => setFindIdx(0), [find]);
  const jumpTo = useCallback((i: number) => {
    const el = document.querySelector<HTMLElement>(`[data-msg="${i}"]`);
    if (!el) return;
    stick.current = false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("ring-2", "ring-amber-300/70", "rounded-xl");
    setTimeout(() => el.classList.remove("ring-2", "ring-amber-300/70"), 1400);
  }, []);
  useEffect(() => {
    if (!findOpen) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setFindOpen(false); setFind(""); }
      if (e.key === "Enter" && matches.length) {
        e.preventDefault();
        const next = (findIdx + (e.shiftKey ? -1 : 1) + matches.length) % matches.length;
        setFindIdx(next);
        jumpTo(matches[next]);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [findOpen, matches, findIdx, jumpTo]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && !findOpen) { e.preventDefault(); setFindOpen(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [findOpen]);

  useEffect(() => {
    api<{ lastRef?: string; defaultRef: string }>("/settings", { silent: true }).then((s) => setRef(s.lastRef || s.defaultRef || "auto")).catch(() => undefined);
  }, []);

  /* scrolling */
  const sc = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [showDown, setShowDown] = useState(false);
  const [showUp, setShowUp] = useState(false);
  const onScroll = () => {
    const el = sc.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    stick.current = dist < 90;
    setShowDown(dist > 260);
    setShowUp(el.scrollTop > 400);
  };
  useLayoutEffect(() => {
    if (stick.current && sc.current) sc.current.scrollTop = sc.current.scrollHeight;
  }, [tick, msgs.length, running]);

  const raf = useRef<number | undefined>(undefined);
  const schedule = () => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = undefined;
      setTick((t) => t + 1);
    });
  };

  /* run attach */
  const attach = useCallback(async (id: string, run: string, liveMsg: Msg, from = 0) => {
    runRef.current.ac?.abort();
    const ac = new AbortController();
    runRef.current = { id: run, msg: liveMsg, ac };
    setRunning(true);
    const agentFlag = !!liveMsg.flags?.agent;
    const res = await readEvents(run, from, (ev) => {
      applyEv(liveMsg, ev);
      if (ev.t === "fs") {
        setFsTick((t) => t + 1);
        if (ev.path) setFollowPath(ev.path);
      }
      if ((ev.t === "tool" || ev.t === "plan") && agentFlag && !wsOpenRef.current && !runRef.current.ac?.signal.aborted) setWsOpen(true);
      schedule();
    }, ac.signal);
    if (ac.signal.aborted) return;
    if (res === "lost") {
      const c = await api<Chat>(`/chats/${id}`, { silent: true }).catch(() => null);
      if (c && chatIdRef.current === id) setMsgs(withParts(c.messages));
    }
    setRunning(false);
    runRef.current.msg = null;
    setTick((t) => t + 1);
    setFsTick((t) => t + 1);
    chats.reload(true);
    const c = await api<Chat>(`/chats/${id}`, { silent: true }).catch(() => null);
    if (c && chatIdRef.current === id) {
      setTitle(c.title);
      if (c.projectId) setProjectId(c.projectId);
    }
    // Auto-title the conversation the first time it gets a real answer.
    if (c && chatIdRef.current === id && (!c.title || c.title === "New chat") && c.messages.some((m) => m.role === "user")) {
      void api<{ title?: string }>(`/chats/${id}/title`, { method: "POST", body: {}, silent: true })
        .then((r) => {
          if (r?.title && chatIdRef.current === id) {
            setTitle(r.title);
            chats.reload(true);
          }
        })
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const newChat = useCallback(() => {
    runRef.current.ac?.abort();
    chatIdRef.current = null;
    setChatId(null);
    setMsgs([]);
    setTitle("New chat");
    setProjectId(null);
    setRunning(false);
    setValue("");
    setAtts([]);
    setActiveSkills([]);
    setFollowPath(null);
    stick.current = true;
    setHistM(false);
  }, []);

  const openChat = useCallback(async (id: string) => {
    runRef.current.ac?.abort();
    setHistM(false);
    const c = await api<Chat & { activeRunId?: string }>(`/chats/${id}`);
    chatIdRef.current = c.id;
    setChatId(c.id);
    setTitle(c.title);
    setProjectId(c.projectId || null);
    setActiveSkills(c.activeSkills || []);
    setRunning(false);
    setAtts([]);
    setFollowPath(null);
    stick.current = true;
    const list = withParts(c.messages);
    setMsgs(list);
    if (c.activeRunId) {
      const live = list[list.length - 1];
      if (live && live.role === "assistant" && live.runId === c.activeRunId) {
        live.parts = [];
        live.status = "streaming";
        live.usage = undefined;
        void attach(c.id, c.activeRunId, live, 0);
        if (live.flags?.agent) setWsOpen(true);
      }
    }
  }, [attach]);

  const ensureChat = async () => {
    if (chatIdRef.current) return chatIdRef.current;
    const c = await api<Chat>("/chats", { method: "POST", body: {} });
    chatIdRef.current = c.id;
    setChatId(c.id);
    chats.reload(true);
    return c.id;
  };
  const ensureProject = async () => {
    const id = await ensureChat();
    const p = await api<Project>("/projects/for-chat", { method: "POST", body: { chatId: id } });
    setProjectId(p.id);
    return p.id;
  };

  const uploadFiles = async (files: File[], paths?: string[]) => {
    if (!files.length) return;
    const id = await ensureChat();
    const pend: PendingAtt[] = files.map((f) => ({ name: paths ? paths[files.indexOf(f)]?.split("/")[0] || f.name : f.name, type: f.type, size: f.size, uploading: true, isImage: f.type.startsWith("image/"), preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined }));
    const uniq = paths ? [pend[0]] : pend;
    setAtts((a) => [...a, ...uniq]);
    try {
      const fd = new FormData();
      fd.set("chatId", id);
      files.forEach((f) => fd.append("file", f));
      fd.set("paths", JSON.stringify(paths || []));
      const r = await api<{ project: Project; attachments: PendingAtt[] }>("/workspace/upload", { method: "POST", body: fd });
      setProjectId(r.project.id);
      setAtts((a) => [...a.filter((x) => !uniq.includes(x)), ...r.attachments.map((att) => ({ ...att, preview: pend.find((p) => p.name === att.name)?.preview }))]);
      setFsTick((t) => t + 1);
      toast(`${r.attachments.length} item(s) loaded into the workspace`);
    } catch {
      setAtts((a) => a.filter((x) => !uniq.includes(x)));
    }
  };

  const attachLocal = async (path: string) => {
    const id = await ensureChat();
    try {
      const p = await api<Project>("/projects/local", { method: "POST", body: { path, chatId: id } });
      setProjectId(p.id);
      setWsOpen(true);
      setFlags({ ...flags, agent: true });
      toast(`Local folder attached: ${p.name} — Agent mode enabled`);
    } catch (e) {
      toast(`The folder was not attached: ${(e as Error)?.message || e}`, "err");
    }
  };

  const startRun = async (id: string, text?: string, attachments?: PendingAtt[], opts?: { resume?: boolean; flags?: Flags }) => {
    stick.current = true;
    try {
      const r = await api<{ runId: string }>("/runs", { method: "POST", body: { chatId: id, text, resume: !!opts?.resume, attachments: attachments?.map(({ uploading, preview, error, ...a }) => (void uploading, void preview, void error, a)), ref, flags: opts?.flags || flags } });
      const c = await api<Chat>(`/chats/${id}`);
      setTitle(c.title);
      setMsgs(withParts(c.messages));
      const live = c.messages[c.messages.length - 1];
      void attach(id, r.runId, live);
      chats.reload(true);
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };

  const send = async () => {
    const text = value.trim();
    if (!text && !atts.length) return;
    if (running) return;
    const id = await ensureChat();
    if (flags.agent) {
      await ensureProject();
      setWsOpen(true);
    }
    const a = atts;
    setValue("");
    setAtts([]);
    await startRun(id, text || "(see attached files)", a);
  };
  const stop = async () => {
    if (runRef.current.id) await api(`/runs/${runRef.current.id}/stop`, { method: "POST" });
  };
  const approve = (toolId: string, allow: boolean, always?: boolean) => {
    void api(`/runs/${runRef.current.id}/approve`, { method: "POST", body: { toolId, allow, always } });
  };
  const rerun = async (list: Msg[]) => {
    const id = chatIdRef.current;
    if (!id) return;
    await api(`/chats/${id}`, { method: "PUT", body: { messages: list } });
    setMsgs(list);
    await startRun(id);
  };
  const onEdit = (i: number, text: string) => rerun([...msgs.slice(0, i), { ...msgs[i], parts: [{ type: "text", text }] }]);
  const onResend = (i: number) => rerun(msgs.slice(0, i + 1));
  const onRegen = (i: number) => rerun(msgs.slice(0, i));
  const onDelete = async (i: number) => {
    const id = chatIdRef.current;
    if (!id) return;
    const next = msgsRef.current.filter((_, k) => k !== i);
    await api(`/chats/${id}`, { method: "PUT", body: { messages: next } });
    setMsgs(next);
  };
  const onFeedback = async (i: number, v: "good" | "bad" | null, note?: string) => {
    const id = chatIdRef.current;
    if (!id) return;
    // read the latest messages from the ref: the row may call this while a run is streaming
    const next = msgsRef.current.map((m, k) => (k === i ? { ...m, feedback: v ?? undefined, feedbackNote: v ? note ?? m.feedbackNote : undefined } : m));
    setMsgs(next);
    void api(`/chats/${id}`, { method: "PUT", body: { messages: next }, silent: true }).catch(() => undefined);
    if (v === "good") toast("Thanks — marked as a good response");
    else if (v === "bad") toast("Thanks — this feedback helps improve the responses");
  };
  const onContinue = (i: number) => {
    const id = chatIdRef.current;
    if (!id) return;
    // The answer continues with the same modes it had before.
    const prev = msgs[i];
    const f = prev?.flags;
    void startRun(id, undefined, undefined, { resume: true, flags: f ? { thinking: !!f.thinking, web: !!f.web, agent: !!f.agent } : flags });
  };

  /* ── branch: fork the conversation at a message into a new chat ── */
  const onBranch = async (i: number) => {
    const id = chatIdRef.current;
    if (!id) return;
    const head = msgs.slice(0, i + 1);
    try {
      const c = await api<Chat>("/chats", { method: "POST", body: { title: `${title} (branch)`.slice(0, 100), messages: head, from: id } });
      chatIdRef.current = c.id;
      setChatId(c.id);
      setMsgs(withParts(c.messages));
      setTitle(c.title);
      setProjectId(c.projectId || null);
      chats.reload(true);
      toast("Branched into a new chat — edit and continue from here");
    } catch {
      toast("Could not create the branch", "err");
    }
  };

  /* ── export the conversation ── */
  const exportChat = async (kind: "md" | "json") => {
    const id = chatIdRef.current;
    if (!id) return toast("Nothing to export yet", "info");
    if (kind === "json") {
      const c = await api<Chat>(`/chats/${id}`);
      downloadBlob(`${(c.title || "chat").replace(/[^\w-]+/g, "_")}.json`, JSON.stringify(c, null, 2), "application/json");
      return;
    }
    const md = [`# ${title}`, "", `*Exported from Lumivane · ${new Date().toLocaleString()}*`, "", ...msgs.flatMap((m) => {
      const t = m.parts.map((p) => (p.type === "text" ? p.text : p.type === "think" ? `_thinking: ${p.text}_` : p.type === "tool" ? `_tool: ${p.name ?? ""} ${p.summary ?? ""}_` : "")).join("\n").trim();
      return [`## ${m.role === "user" ? "You" : m.model?.label || "Assistant"}`, "", t, ""];
    })].join("\n");
    downloadBlob(`${(title || "chat").replace(/[^\w-]+/g, "_")}.md`, md, "text/markdown");
    toast("Conversation exported");
  };

  const saveToWorkspace = async (filename: string, code: string) => {
    const pid = projectId || (await ensureProject());
    await api(`/workspace/${pid}/file`, { method: "PUT", body: { path: filename, content: code + "\n" } });
    setFsTick((t) => t + 1);
    setFollowPath(filename);
    /* The file is shown in the preview of the workspace right away. */
    setPvTarget(filename);
    setWsOpen(true);
    toast(`Saved ${filename} to the workspace`);
  };
  const toggleSkill = (name: string) => {
    const next = activeSkills.includes(name) ? activeSkills.filter((s) => s !== name) : [...activeSkills, name];
    setActiveSkills(next);
    if (chatIdRef.current) void api(`/chats/${chatIdRef.current}`, { method: "PUT", body: { activeSkills: next }, silent: true }).catch(() => undefined);
    else toast("Skill will apply after you send the first message", "info");
  };

  // when starting a chat, the first user message with /terse, /blunt … makes that style sticky server side; sync after load.
  // The Skills page hands over a draft through storage because it navigates with a full page load.
  useEffect(() => {
    const f = (e: Event) => setValue((e as CustomEvent<string>).detail);
    bus.addEventListener("prefill", f);
    const stashed = takePrefill();
    if (stashed) bus.dispatchEvent(new CustomEvent("prefill", { detail: stashed }));
    return () => bus.removeEventListener("prefill", f);
  }, []);

  const filtered = useMemo(() => (chats.data || []).filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase())), [chats.data, q]);
  const doRename = async (id: string) => {
    if (rename.trim()) await api(`/chats/${id}`, { method: "PUT", body: { title: rename.trim() } });
    setRenaming(null);
    chats.reload(true);
    if (id === chatId) setTitle(rename.trim() || title);
  };
  const delChat = async (id: string) => {
    const c = chats.data?.find((x) => x.id === id);
    if (!window.confirm("Delete this chat?\n\n• Managed workspace: its folder and files are erased from disk.\n• Local folder: only the link is removed — your own files are kept.\n• Any server started by the agent is stopped.")) return;
    const r = await api<{ cleanup?: { removed?: boolean; kind?: string; files?: number; bytes?: number; killed?: number; dir?: string } }>(`/chats/${id}`, { method: "DELETE" });
    if (id === chatId) newChat();
    chats.reload(true);
    const cl = r?.cleanup;
    if (cl?.removed) {
      toast(cl.kind === "managed" ? `Chat deleted · removed ${cl.files ?? 0} file(s) (${Math.round((cl.bytes ?? 0) / 1024)} KB) from ${cl.dir}${cl.killed ? ` · stopped ${cl.killed} process(es)` : ""}` : `Chat deleted · unlinked local folder ${cl.dir} (files kept)${cl.killed ? ` · stopped ${cl.killed} process(es)` : ""}`);
    }
  };
  const pin = async (c: ChatSummary) => {
    await api(`/chats/${c.id}`, { method: "PUT", body: { pinned: !c.pinned } });
    chats.reload(true);
  };

  const live = running ? msgs[msgs.length - 1] : null;
  const livePlan = live?.parts.find((p) => p.type === "plan") as Extract<Msg["parts"][number], { type: "plan" }> | undefined;

  const HistoryPanel = (
    <div className="h-full flex flex-col bg-[var(--panel)] min-w-0 w-full" style={{ minWidth: 220 }}>
      <div className="flex items-center gap-2 px-3 h-14 shrink-0">
        <History className="size-4 text-violet-300" />
        <span className="text-sm font-semibold flex-1">Chats</span>
        <button className="btn btn-primary btn-sm" onClick={newChat}><MessageSquarePlus className="size-3.5" /> New</button>
        {mobile && <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setHistM(false)}><X className="size-4" /></button>}
      </div>
      <div className="px-3 pb-2 relative">
        <Search className="size-3.5 absolute left-6 top-1/2 -translate-y-[65%] text-slate-500" />
        <input className="input !h-8 !pl-8 !text-xs" placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-0.5">
        {filtered.map((c) => (
          <div key={c.id} onClick={() => renaming !== c.id && openChat(c.id)} className={cx("group relative flex items-center gap-2 px-3 py-2.5 rounded-xl cursor-pointer transition", chatId === c.id ? "bg-gradient-to-r from-violet-500/20 to-transparent" : "hover:bg-white/[.05]")}>
            {c.running && <span className="size-2 rounded-full bg-emerald-400 pulse-dot shrink-0" />}
            {c.pinned && !c.running && <Pin className="size-3 text-violet-300 shrink-0" />}
            <div className="min-w-0 flex-1">
              {renaming === c.id ? (
                <input autoFocus className="input !h-7 !text-xs" value={rename} onChange={(e) => setRename(e.target.value)} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Enter") void doRename(c.id); if (e.key === "Escape") setRenaming(null); }} onBlur={() => void doRename(c.id)} />
              ) : (
                <>
                  <div className="text-[13px] truncate font-medium">{c.title}</div>
                  <div className="text-[10.5px] text-slate-500">{timeAgo(c.updatedAt)} · {c.count} msg</div>
                </>
              )}
            </div>
            {renaming !== c.id && (
              <div className="flex shrink-0 opacity-0 group-hover:opacity-100 max-md:opacity-100 transition bg-gradient-to-l from-[var(--panel)] via-[var(--panel)] to-transparent pl-3">
                <button className="btn btn-ghost btn-sm btn-icon" title={c.pinned ? "Unpin" : "Pin"} onClick={(e) => { e.stopPropagation(); void pin(c); }}>{c.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}</button>
                <button className="btn btn-ghost btn-sm btn-icon" title="Rename" onClick={(e) => { e.stopPropagation(); setRename(c.title); setRenaming(c.id); }}><Edit3 className="size-3.5" /></button>
                <button className="btn btn-ghost btn-sm btn-icon hover:text-rose-300" title="Delete" onClick={(e) => { e.stopPropagation(); void delChat(c.id); }}><Trash2 className="size-3.5" /></button>
              </div>
            )}
          </div>
        ))}
        {chats.data && !filtered.length && <div className="text-xs text-slate-500 text-center py-10">{q ? "No chats match" : "No chats yet"}</div>}
      </div>
    </div>
  );

  return (
    <CodeCtx.Provider value={{ save: saveToWorkspace }}>
      <div className="h-full flex min-w-0 relative">
        {/* chat history: an inline panel on desktop (pushes the conversation, never covers the main sidebar);
            collapsed = width 0 and inert. Phones get a drawer, like the main menu does. */}
        {!mobile && (
          <aside
            style={{ width: histOpen ? hw : 0, maxWidth: histOpen ? "clamp(220px, 38%, 460px)" : 0 }}
            inert={!histOpen}
            aria-hidden={!histOpen}
            className={cx("relative shrink-0 overflow-hidden ease-out", histOpen ? "shadow-[1px_0_0_var(--line)]" : "pointer-events-none", !aHist && "transition-[width] duration-200")}
          >
            {HistoryPanel}
            <div onPointerDown={dHist} className={cx("absolute top-0 bottom-0 right-0 w-[6px] cursor-col-resize touch-none", aHist && "active")}>
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[3px] rounded-full transition-colors hover:bg-violet-400/40" />
            </div>
          </aside>
        )}
        {mobile && histM && (
          <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Chat history">
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setHistM(false)} />
            <div className="absolute left-0 top-0 bottom-0 w-[88%] max-w-sm fade-up">{HistoryPanel}</div>
          </div>
        )}

        <section className="flex-1 min-w-0 flex flex-col relative">
          <header className="h-14 shrink-0 flex items-center gap-2 px-3 sm:px-4 relative z-20">
            {mobile ? (
              <button className="btn btn-ghost btn-icon" onClick={() => setHistM(true)} title="Chat history" aria-label="Chat history"><History className="size-[18px]" /></button>
            ) : (
              <PanelButton side="left" open={histOpen} onClick={() => setHistOpen(!histOpen)} label="chat history" />
            )}
            <div className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-slate-200">{title === "New chat" ? <span className="text-slate-500">New chat</span> : title}</div>
            <button className={cx("btn btn-ghost btn-icon", findOpen && "bg-violet-500/25 text-violet-200")} title="Find in conversation (Ctrl+F)" onClick={() => setFindOpen((v) => !v)}><Search className="size-[18px]" /></button>
            <div className="relative">
              <button className="btn btn-ghost btn-icon" title="Export conversation" onClick={() => setExportOpen((v) => !v)}><Download className="size-[18px]" /></button>
              {exportOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setExportOpen(false)} />
                  <div className="absolute right-0 top-10 z-40 w-52 card2 p-1.5 shadow-2xl fade-up">
                    <button className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/[.07] text-[13px] flex items-center gap-2" onClick={() => { setExportOpen(false); void exportChat("md"); }}><FileText className="size-4 text-slate-400" /> Export as Markdown</button>
                    <button className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/[.07] text-[13px] flex items-center gap-2" onClick={() => { setExportOpen(false); void exportChat("json"); }}><Code2 className="size-4 text-slate-400" /> Export as JSON</button>
                    <button className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/[.07] text-[13px] flex items-center gap-2" onClick={() => { setExportOpen(false); void copyText(msgs.map((m) => `${m.role === "user" ? "You" : m.model?.label || "Assistant"}: ${m.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ")}`).join("\n\n")); }}><Copy className="size-4 text-slate-400" /> Copy all text</button>
                  </div>
                </>
              )}
            </div>
            <ModelPicker value={ref} onChange={(r) => setRef(r)} align="right" />
            <button className="btn btn-ghost btn-icon" title="New chat" onClick={newChat}><MessageSquarePlus className="size-[18px]" /></button>
            <PanelButton side="right" open={wsOpen} onClick={() => setWsOpen(!wsOpen)} label="workspace" className={cx(wsOpen && "bg-violet-500/20 text-[color:var(--on-tint)]")}>
              <span className="hidden lg:inline">Workspace</span>
            </PanelButton>
          </header>

          {findOpen && (
            <div className="absolute top-14 left-1/2 -translate-x-1/2 z-30 w-[min(560px,92vw)] card2 p-2 flex items-center gap-2 shadow-2xl fade-up">
              <Search className="size-4 text-slate-500 shrink-0" />
              <input autoFocus className="flex-1 bg-transparent outline-none text-[13px]" placeholder="Find in this conversation…" value={find} onChange={(e) => setFind(e.target.value)} />
              <span className="text-[11px] text-slate-500 tabular-nums shrink-0">{find.trim() ? (matches.length ? `${findIdx + 1}/${matches.length}` : "no match") : ""}</span>
              <button className="btn btn-ghost btn-sm btn-icon" disabled={!matches.length} onClick={() => { const n = (findIdx - 1 + matches.length) % matches.length; setFindIdx(n); jumpTo(matches[n]); }} title="Previous (Shift+Enter)"><ChevronUp className="size-3.5" /></button>
              <button className="btn btn-ghost btn-sm btn-icon" disabled={!matches.length} onClick={() => { const n = (findIdx + 1) % matches.length; setFindIdx(n); jumpTo(matches[n]); }} title="Next (Enter)"><ChevronDown className="size-3.5" /></button>
              <button className="btn btn-ghost btn-sm btn-icon" onClick={() => { setFindOpen(false); setFind(""); }} title="Close (Esc)"><X className="size-3.5" /></button>
            </div>
          )}

          <div ref={sc} onScroll={onScroll} className="flex-1 min-h-0 overflow-y-auto relative">
            <div className="max-w-3xl mx-auto px-3 sm:px-6 pb-6 pt-2 space-y-6 min-h-full">
              {msgs.length === 0 ? (
                <div className="pt-[8vh] sm:pt-[12vh] text-center fade-up">
                  <div className="flex justify-center mb-5"><Logo size={64} /></div>
                  <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight"><span className="gradient-text">How can I help you today?</span></h1>
                  <p className="text-sm text-slate-400 mt-2 max-w-md mx-auto">Chat, research the web, or switch on Agent to plan, code, install, run and verify real projects in a live workspace.</p>
                  <div className="grid sm:grid-cols-2 gap-2.5 mt-8 text-left">
                    {SUGGESTIONS.map((s) => (
                      <button key={s.t} onClick={() => { setValue(s.t); setFlags({ ...flags, agent: !!s.agent || flags.agent, web: !!s.web || flags.web, thinking: !!s.thinking || flags.thinking }); }} className="card2 p-3.5 flex gap-3 hover:bg-white/[.07] transition text-[13px] text-slate-300">
                        <s.icon className="size-4 text-violet-300 shrink-0 mt-0.5" />{s.t}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                msgs.map((m, i) => (
                  <div key={m.id} data-msg={i} className="scroll-mt-24">
                    {m.hidden ? null : <MessageView key={m.id} m={m} i={i} tick={m === live ? tick : 0} running={running} isLiveMsg={m === live} projectId={projectId || undefined} onEdit={onEdit} onDelete={onDelete} onResend={onResend} onRegen={onRegen} onContinue={onContinue} onApprove={approve} onBranch={onBranch} onFeedback={onFeedback} />}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* scroll buttons */}
          <div className="absolute right-4 sm:right-6 bottom-[150px] z-20 flex flex-col gap-2">
            {showUp && <button className="size-9 rounded-full grid place-items-center menu hover:scale-110 transition" title="Go to top" onClick={() => sc.current?.scrollTo({ top: 0, behavior: "smooth" })}><ArrowUp className="size-4" /></button>}
            {showDown && <button className="size-9 rounded-full grid place-items-center bg-gradient-to-br from-violet-500 to-sky-400 shadow-lg hover:scale-110 transition" title="Jump to latest" onClick={() => { stick.current = true; sc.current?.scrollTo({ top: sc.current.scrollHeight, behavior: "smooth" }); }}><ArrowDown className="size-4" /></button>}
          </div>

          <Composer
            value={value}
            setValue={setValue}
            onSend={send}
            onStop={stop}
            running={running}
            flags={flags}
            setFlags={setFlags}
            atts={atts}
            setAtts={setAtts}
            onFiles={uploadFiles}
            onPickLocal={() => setPicker(true)}
            skills={skills.data || []}
            activeSkills={activeSkills}
            toggleSkill={toggleSkill}
            modelSlot={null}
            planDock={
              livePlan ? (
                <div className="max-w-3xl mx-auto mb-2 px-1">
                  <div className="flex items-center gap-3 text-[11.5px] text-slate-400">
                    <span className="font-medium text-slate-300">Plan</span>
                    <div className="flex-1 h-1.5 rounded-full bg-white/[.08] overflow-hidden"><div className="h-full bg-gradient-to-r from-violet-400 to-emerald-300 transition-all duration-700" style={{ width: `${(livePlan.items.filter((i) => i.status === "done").length / Math.max(1, livePlan.items.length)) * 100}%` }} /></div>
                    <span className="tabular-nums">{livePlan.items.filter((i) => i.status === "done").length}/{livePlan.items.length}</span>
                  </div>
                </div>
              ) : null
            }
          />
        </section>

        {wsOpen && !mobile && (
          <aside style={{ width: ww }} className="relative shrink-0 shadow-[-1px_0_0_var(--line)]">
            <div onPointerDown={dWs} className={cx("absolute top-0 bottom-0 left-0 w-[6px] z-20 cursor-col-resize touch-none", aWs && "active")}>
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[3px] rounded-full transition-colors hover:bg-violet-400/40" />
            </div>
            <Workspace projectId={projectId} chatId={chatId} running={running} tick={fsTick} followPath={followPath} previewPath={pvTarget} onClose={() => setWsOpen(false)} onUpload={uploadFiles} onLocal={attachLocal} ensureProject={ensureProject} />
          </aside>
        )}
        {wsOpen && mobile && (
          <div className="fixed inset-0 z-[55] bg-[var(--panel)] fade-up">
            <Workspace projectId={projectId} chatId={chatId} running={running} tick={fsTick} followPath={followPath} previewPath={pvTarget} onClose={() => setWsOpen(false)} onUpload={uploadFiles} onLocal={attachLocal} ensureProject={ensureProject} />
          </div>
        )}
        <FolderPicker open={picker} onClose={() => setPicker(false)} onPick={attachLocal} />
      </div>
    </CodeCtx.Provider>
  );
}
