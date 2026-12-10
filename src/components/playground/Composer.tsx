"use client";
import { ArrowUp, Brain, FileUp, FolderUp, Globe, Languages, Loader2, Mic, MicOff, Plus, Puzzle, Square, Workflow, X, FolderOpen, Image as ImageIcon, FileCode2, Folder } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Att, Skill } from "@/lib/types";
import { cx, toast, useLocal } from "@/lib/client";
import { Popover } from "../ui";

export interface PendingAtt extends Att {
  uploading?: boolean;
  preview?: string;
  error?: string;
}
export interface Flags {
  thinking: boolean;
  web: boolean;
  agent: boolean;
}

const LANGS: [string, string][] = [
  ["auto", "Auto-detect"], ["en-US", "English (US)"], ["en-GB", "English (UK)"], ["bn-BD", "বাংলা (Bangla)"], ["hi-IN", "हिन्दी (Hindi)"], ["ur-PK", "اردو (Urdu)"], ["ar-SA", "العربية (Arabic)"],
  ["es-ES", "Español"], ["fr-FR", "Français"], ["de-DE", "Deutsch"], ["pt-BR", "Português"], ["it-IT", "Italiano"], ["ru-RU", "Русский"], ["tr-TR", "Türkçe"], ["id-ID", "Bahasa Indonesia"],
  ["ja-JP", "日本語"], ["ko-KR", "한국어"], ["zh-CN", "中文 (简体)"], ["th-TH", "ไทย"], ["vi-VN", "Tiếng Việt"], ["ta-IN", "தமிழ்"], ["fa-IR", "فارسی"],
];
const detectLang = (s: string): string | null => {
  if (/[\u0980-\u09FF]/.test(s)) return "bn-BD";
  if (/[\u0900-\u097F]/.test(s)) return "hi-IN";
  if (/[\u0B80-\u0BFF]/.test(s)) return "ta-IN";
  if (/[\u0E00-\u0E7F]/.test(s)) return "th-TH";
  if (/[\u3040-\u30FF]/.test(s)) return "ja-JP";
  if (/[\uAC00-\uD7AF]/.test(s)) return "ko-KR";
  if (/[\u4E00-\u9FFF]/.test(s)) return "zh-CN";
  if (/[\u0600-\u06FF]/.test(s)) return /[پچژگ]/.test(s) ? "fa-IR" : /[ٹڈڑںے]/.test(s) ? "ur-PK" : "ar-SA";
  if (/[\u0400-\u04FF]/.test(s)) return "ru-RU";
  return null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SR = any;

export function Composer({ value, setValue, onSend, onStop, running, flags, setFlags, atts, setAtts, onFiles, onPickLocal, skills, activeSkills, toggleSkill, modelSlot, planDock, disabled }: {
  value: string;
  setValue: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  running: boolean;
  flags: Flags;
  setFlags: (f: Flags) => void;
  atts: PendingAtt[];
  setAtts: (a: PendingAtt[]) => void;
  onFiles: (files: File[], paths?: string[]) => void;
  onPickLocal: () => void;
  skills: Skill[];
  activeSkills: string[];
  toggleSkill: (name: string) => void;
  modelSlot: ReactNode;
  planDock?: ReactNode;
  disabled?: boolean;
}) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const dirIn = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [lang, setLang] = useLocal("voice-lang", "auto");
  const [rec, setRec] = useState(false);
  const recRef = useRef<SR>(null);
  const baseText = useRef("");
  const curLang = useRef("en-US");
  const [slashIdx, setSlashIdx] = useState(0);

  useEffect(() => {
    const el = ta.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 260) + "px";
    }
  }, [value]);

  const slash = useMemo(() => {
    const m = /^\/([a-z0-9-]*)$/i.exec(value);
    if (!m) return [];
    return skills.filter((s) => s.enabled && s.name.startsWith(m[1].toLowerCase())).slice(0, 8);
  }, [value, skills]);

  const onPaste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (files.length) {
      e.preventDefault();
      onFiles(files.map((f, i) => (f.name === "image.png" ? new File([f], `screenshot-${Date.now()}-${i}.png`, { type: f.type }) : f)));
    }
  };
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const items = [...e.dataTransfer.items];
    const files: File[] = [];
    const paths: string[] = [];
    const walk = async (entry: any, base: string) => {
      if (entry.isFile) {
        const f: File = await new Promise((r) => entry.file(r));
        files.push(f);
        paths.push(base + f.name);
      } else if (entry.isDirectory) {
        const rd = entry.createReader();
        const ents: any[] = await new Promise((r) => rd.readEntries(r));
        for (const en of ents) await walk(en, base + entry.name + "/");
      }
    };
    const entries = items.map((it) => (it as any).webkitGetAsEntry?.()).filter(Boolean);
    if (entries.length) {
      for (const en of entries) await walk(en, "");
      if (files.length) onFiles(files, paths);
    } else if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]);
  };

  /* voice */
  const startRec = useCallback(
    (language: string) => {
      const W = window as SR;
      const SRc = W.SpeechRecognition || W.webkitSpeechRecognition;
      if (!SRc) return toast("Voice input isn't supported in this browser (try Chrome / Edge / Safari).", "err");
      const r = new SRc();
      r.lang = language;
      r.interimResults = true;
      r.continuous = true;
      curLang.current = language;
      r.onresult = (ev: SR) => {
        let txt = "";
        for (let i = 0; i < ev.results.length; i++) txt += ev.results[i][0].transcript;
        setValue((baseText.current ? baseText.current + " " : "") + txt);
        if (lang === "auto") {
          const d = detectLang(txt);
          if (d && d !== curLang.current) {
            baseText.current = (baseText.current ? baseText.current + " " : "") + txt;
            r.onend = null;
            r.stop();
            setTimeout(() => startRec(d), 150);
          }
        }
      };
      r.onerror = (e: SR) => {
        if (e.error !== "no-speech" && e.error !== "aborted") toast(`Voice input error: ${e.error}`, "err");
        setRec(false);
      };
      r.onend = () => setRec(false);
      recRef.current = r;
      try {
        r.start();
        setRec(true);
      } catch { /* already started */ }
    },
    [lang, setValue],
  );
  const toggleRec = () => {
    if (rec) {
      recRef.current?.stop();
      setRec(false);
      return;
    }
    baseText.current = value;
    startRec(lang === "auto" ? navigator.language || "en-US" : lang);
  };

  const canSend = (value.trim() || atts.length) && !atts.some((a) => a.uploading) && !disabled;
  const chips: { label: string; icon: ReactNode; off: () => void; cls: string }[] = [];
  if (flags.thinking) chips.push({ label: "Thinking", icon: <Brain className="size-3.5" />, off: () => setFlags({ ...flags, thinking: false }), cls: "bg-fuchsia-400/15 text-fuchsia-200" });
  if (flags.web) chips.push({ label: "Web search", icon: <Globe className="size-3.5" />, off: () => setFlags({ ...flags, web: false }), cls: "bg-cyan-400/15 text-cyan-200" });
  if (flags.agent) chips.push({ label: "Agent", icon: <Workflow className="size-3.5" />, off: () => setFlags({ ...flags, agent: false }), cls: "bg-violet-400/20 text-violet-200" });
  for (const s of activeSkills) chips.push({ label: "/" + s, icon: <Puzzle className="size-3.5" />, off: () => toggleSkill(s), cls: "bg-amber-400/15 text-amber-200" });

  const MenuItem = ({ icon, label, sub, on, onClick }: { icon: ReactNode; label: string; sub?: string; on?: boolean; onClick: () => void }) => (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[.07] text-left">
      <span className={cx("size-8 rounded-lg grid place-items-center shrink-0", on ? "bg-violet-400/25 text-violet-200" : "bg-white/[.06] text-slate-300")}>{icon}</span>
      <span className="min-w-0 flex-1"><span className="block text-[13px] font-medium">{label}</span>{sub && <span className="block text-[11px] text-slate-500 truncate">{sub}</span>}</span>
      {on !== undefined && <span className="switch" data-on={on} />}
    </button>
  );

  return (
    <div className="px-3 sm:px-6 pb-3 pt-1 relative">
      {planDock}
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={cx("composer relative max-w-3xl mx-auto rounded-[22px] bg-[var(--panel2)] transition", drag && "ring-2 ring-violet-400")}
      >
        {slash.length > 0 && (
          <div className="absolute bottom-full mb-2 left-0 right-0 menu p-1.5 z-30 max-h-64 overflow-auto">
            {slash.map((s, i) => (
              <button key={s.id} onMouseEnter={() => setSlashIdx(i)} onClick={() => { setValue(`/${s.name} `); ta.current?.focus(); }} className={cx("w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left", i === slashIdx % slash.length && "bg-white/[.08]")}>
                <Puzzle className="size-4 text-amber-300 shrink-0" />
                <span className="min-w-0"><span className="text-[13px] font-medium">/{s.name}</span><span className="block text-[11px] text-slate-500 truncate">{s.description}</span></span>
              </button>
            ))}
          </div>
        )}
        {(chips.length > 0 || atts.length > 0) && (
          <div className="flex flex-wrap gap-1.5 px-3 pt-3">
            {chips.map((c) => (
              <span key={c.label} className={cx("inline-flex items-center gap-1.5 h-7 pl-2 pr-1 rounded-full text-[11.5px] font-medium", c.cls)}>
                {c.icon}{c.label}
                <button onClick={c.off} className="size-5 rounded-full hover:bg-white/15 grid place-items-center" aria-label={`Disable ${c.label}`}><X className="size-3" /></button>
              </span>
            ))}
            {atts.map((a, i) => (
              <span key={i} className={cx("inline-flex items-center gap-1.5 h-7 pl-1.5 pr-1 rounded-lg bg-white/[.08] text-[11.5px] text-slate-200 max-w-[230px]", a.error && "ring-1 ring-rose-400/50")} title={a.error || a.extracted}>
                {a.preview ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={a.preview} alt="" className="size-5 rounded object-cover" /> : a.type === "folder" ? <Folder className="size-3.5 text-slate-400" /> : a.isImage ? <ImageIcon className="size-3.5 text-slate-400" /> : <FileCode2 className="size-3.5 text-slate-400" />}
                <span className="truncate">{a.name}</span>
                {a.uploading ? <Loader2 className="size-3 animate-spin mx-1" /> : <button onClick={() => setAtts(atts.filter((_, k) => k !== i))} className="size-5 rounded-md hover:bg-white/15 grid place-items-center" aria-label={`Remove ${a.name}`}><X className="size-3" /></button>}
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={ta}
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(e) => setValue(e.target.value)}
          onPaste={onPaste}
          placeholder={flags.agent ? "Describe what to build — the agent will plan, code, run and verify in its workspace…" : "Message Lumivane…  (type / for skills, paste screenshots, drop files)"}
          className="w-full bg-transparent outline-none resize-none px-4 pt-3.5 pb-1 text-[14.5px] leading-relaxed placeholder:text-slate-500 max-h-[260px]"
          onKeyDown={(e) => {
            if (slash.length && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
              e.preventDefault();
              const s = slash[slashIdx % slash.length];
              setValue(`/${s.name} `);
              return;
            }
            if (slash.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setSlashIdx((x) => x + (e.key === "ArrowDown" ? 1 : slash.length - 1));
              return;
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.innerWidth > 768) {
              e.preventDefault();
              if (canSend && !running) onSend();
            }
          }}
        />
        <div className="flex items-center gap-1.5 px-2.5 pb-2.5 pt-1">
          <Popover up width="w-72" trigger={({ open, toggle }) => (
            <button onClick={toggle} className={cx("size-9 rounded-full grid place-items-center transition bg-white/[.07] hover:bg-white/[.13]", open && "bg-violet-400/25 rotate-45")} title="Add files, modes & skills"><Plus className="size-5 transition-transform" /></button>
          )}>
            {(close) => (
              <div>
                <MenuItem icon={<FileUp className="size-4" />} label="Upload files" sub="Images, documents, code, zip / tar archives" onClick={() => { fileIn.current?.click(); close(); }} />
                <MenuItem icon={<FolderUp className="size-4" />} label="Upload folder / project" sub="Loads straight into the workspace" onClick={() => { dirIn.current?.click(); close(); }} />
                <MenuItem icon={<FolderOpen className="size-4" />} label="Open local project folder" sub="Work directly on a folder on this machine" onClick={() => { onPickLocal(); close(); }} />
                <div className="h-px bg-white/[.07] my-1.5 mx-2" />
                <MenuItem icon={<Brain className="size-4" />} label="Thinking" sub="Deliberate step-by-step reasoning" on={flags.thinking} onClick={() => setFlags({ ...flags, thinking: !flags.thinking })} />
                <MenuItem icon={<Globe className="size-4" />} label="Web search" sub="Ground answers with live results" on={flags.web} onClick={() => setFlags({ ...flags, web: !flags.web })} />
                <MenuItem icon={<Workflow className="size-4" />} label="Agent" sub="Plan, code, run commands in the workspace" on={flags.agent} onClick={() => setFlags({ ...flags, agent: !flags.agent })} />
                {skills.length > 0 && (
                  <>
                    <div className="h-px bg-white/[.07] my-1.5 mx-2" />
                    <div className="px-3 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Style skills (sticky)</div>
                    {skills.filter((s) => s.category === "Style").map((s) => (
                      <MenuItem key={s.id} icon={<Puzzle className="size-4" />} label={"/" + s.name} sub={s.description} on={activeSkills.includes(s.name)} onClick={() => toggleSkill(s.name)} />
                    ))}
                  </>
                )}
              </div>
            )}
          </Popover>
          <input ref={fileIn} type="file" multiple hidden onChange={(e) => { if (e.target.files) onFiles([...e.target.files]); e.target.value = ""; }} />
          <input ref={dirIn} type="file" multiple hidden {...({ webkitdirectory: "", directory: "" } as object)} onChange={(e) => { if (e.target.files) { const fs = [...e.target.files]; onFiles(fs, fs.map((f) => (f as File & { webkitRelativePath: string }).webkitRelativePath || f.name)); } e.target.value = ""; }} />
          <div className="min-w-0">{modelSlot}</div>
          <div className="flex-1" />
          <Popover up align="right" width="w-56" trigger={({ toggle }) => (
            <button onClick={toggle} className="btn btn-ghost btn-sm gap-1" title="Voice language"><Languages className="size-3.5" />{lang === "auto" ? "Auto" : lang.split("-")[0]}</button>
          )}>
            {(close) => (
              <div className="max-h-72 overflow-auto">
                {LANGS.map(([c, n]) => (
                  <button key={c} onClick={() => { setLang(c); close(); }} className={cx("w-full text-left px-3 py-1.5 rounded-lg text-[13px] hover:bg-white/[.07] flex", lang === c && "bg-violet-500/20")}>{n}{c === "auto" && <span className="ml-auto text-[10px] text-slate-500">follows speech script</span>}</button>
                ))}
              </div>
            )}
          </Popover>
          <button onClick={toggleRec} className={cx("size-9 rounded-full grid place-items-center transition", rec ? "bg-rose-500/25 text-rose-300 animate-pulse" : "bg-white/[.07] hover:bg-white/[.13] text-slate-300")} title={rec ? "Stop dictation" : `Voice input (${lang === "auto" ? "auto-detect" : lang})`}>{rec ? <MicOff className="size-4" /> : <Mic className="size-4" />}</button>
          {running ? (
            <button onClick={onStop} className="size-9 rounded-full grid place-items-center bg-[var(--text)] text-[var(--bg)] hover:scale-105 transition" title="Stop generating" aria-label="Stop generating"><Square className="size-3.5 fill-current" /></button>
          ) : (
            <button onClick={onSend} disabled={!canSend} className={cx("size-9 rounded-full grid place-items-center transition", canSend ? "btn-send hover:scale-105" : "bg-white/[.07] text-slate-500")} title="Send" aria-label="Send message"><ArrowUp className="size-[18px]" strokeWidth={2.6} /></button>
          )}
        </div>
      </div>
      <div className="text-center text-[10.5px] text-slate-600 mt-2">Lumivane can make mistakes. Agent actions run in your workspace — review permission prompts.</div>
    </div>
  );
}
