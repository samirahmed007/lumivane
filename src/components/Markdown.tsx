"use client";
import { memo, createContext, useContext, useEffect, useId, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import type { Element, ElementContent, Root } from "hast";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import { common, type LanguageFn } from "lowlight";
import { sanitize } from "hast-util-sanitize";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import nginx from "highlight.js/lib/languages/nginx";
import powershell from "highlight.js/lib/languages/powershell";
import elixir from "highlight.js/lib/languages/elixir";
import erlang from "highlight.js/lib/languages/erlang";
import clojure from "highlight.js/lib/languages/clojure";
import groovy from "highlight.js/lib/languages/groovy";
import haskell from "highlight.js/lib/languages/haskell";
import ocaml from "highlight.js/lib/languages/ocaml";
import scala from "highlight.js/lib/languages/scala";
import julia from "highlight.js/lib/languages/julia";
import matlab from "highlight.js/lib/languages/matlab";
import protobuf from "highlight.js/lib/languages/protobuf";
import dart from "highlight.js/lib/languages/dart";
import vbnet from "highlight.js/lib/languages/vbnet";
import scheme from "highlight.js/lib/languages/scheme";
import lisp from "highlight.js/lib/languages/lisp";
import fortran from "highlight.js/lib/languages/fortran";
import nim from "highlight.js/lib/languages/nim";
import tcl from "highlight.js/lib/languages/tcl";
import x86asm from "highlight.js/lib/languages/x86asm";
import armasm from "highlight.js/lib/languages/armasm";
import verilog from "highlight.js/lib/languages/verilog";
import vhdl from "highlight.js/lib/languages/vhdl";
import crystal from "highlight.js/lib/languages/crystal";
import elm from "highlight.js/lib/languages/elm";
import handlebars from "highlight.js/lib/languages/handlebars";
import django from "highlight.js/lib/languages/django";
import twig from "highlight.js/lib/languages/twig";
import erb from "highlight.js/lib/languages/erb";
import glsl from "highlight.js/lib/languages/glsl";
import gradle from "highlight.js/lib/languages/gradle";
import fsharp from "highlight.js/lib/languages/fsharp";
import gherkin from "highlight.js/lib/languages/gherkin";
import coffeescript from "highlight.js/lib/languages/coffeescript";
import latex from "highlight.js/lib/languages/latex";
import qml from "highlight.js/lib/languages/qml";
import { Check, Code2, Copy, Download, Eye, FileCode2, FileText, ImageOff, Play, Save, WrapText, ExternalLink, Table2, X, FileSpreadsheet } from "lucide-react";
import { Chevron } from "./ui";
import { copyText, cx, downloadBlob, toast } from "@/lib/client";
import { extFor, parseFence } from "@/lib/codemeta";
import { useTheme } from "@/lib/theme";
import "katex/dist/katex.min.css";

export const CodeCtx = createContext<{
  save?: (filename: string, code: string) => Promise<void> | void;
  /** true while the message is still streaming — growing code blocks stay clipped */
  live?: boolean;
  /** increments whenever a tool / run starts — code blocks auto-expand */
  pulse?: number;
}>({});

/** Full markdown source of the message part being rendered (used to tell which code block is still being written). */
const SourceCtx = createContext("");

const hastText = (n: any): string => (n.type === "text" ? n.value : (n.children || []).map(hastText).join(""));

/* ───────────────────────── syntax languages ───────────────────────── */
const EXTRA_LANGS: Record<string, LanguageFn> = {
  dockerfile, nginx, powershell, elixir, erlang, clojure, groovy, haskell, ocaml, scala, julia, matlab, protobuf, dart, vbnet, scheme, lisp, fortran, nim, tcl,
  x86asm, armasm, verilog, vhdl, crystal, elm, handlebars, django, twig, erb, glsl, gradle, fsharp, gherkin, coffeescript, latex, qml,
};
type PluggableList = NonNullable<ComponentProps<typeof ReactMarkdown>["remarkPlugins"]>;
const REMARK: PluggableList = [remarkGfm, remarkMath];
const HIGHLIGHT: PluggableList = [
  [
    rehypeHighlight,
    {
      detect: false,
      ignoreMissing: true,
      languages: { ...common, ...EXTRA_LANGS },
      aliases: { dockerfile: ["docker"], powershell: ["ps", "ps1"], coffeescript: ["coffee"], handlebars: ["hbs"], erb: ["ruby+erb"], elixir: ["ex", "exs"], verilog: ["sv"], markdown: ["md"] },
    },
  ],
  rehypeKatex,
];
/** Raw HTML in a message is parsed, then stripped of anything executable (scripts, event handlers, javascript: URLs…) before KaTeX / highlighting add their own trusted markup. */
function rehypeSafeHtml() {
  return (tree: Root) => sanitize(tree);
}
const REHYPE_PLAIN: PluggableList = [...HIGHLIGHT];
const REHYPE_HTML: PluggableList = [rehypeRaw, rehypeSafeHtml, ...HIGHLIGHT];
const HAS_HTML = /<(?=[a-zA-Z!/])(?!!--)[^>]*>/;

/* ───────────────────────── Mermaid diagrams ───────────────────────── */
const MERMAID_VARS = {
  dark: { primaryColor: "rgba(139,124,255,.16)", primaryTextColor: "#e8eaf0", primaryBorderColor: "#8b7cff", lineColor: "#8d95a9", secondaryColor: "rgba(34,211,238,.12)", tertiaryColor: "rgba(255,255,255,.04)", clusterBkg: "rgba(255,255,255,.03)", clusterBorder: "rgba(255,255,255,.12)", nodeTextColor: "#e8eaf0", edgeLabelBackground: "#10121a" },
  light: { primaryColor: "rgba(109,90,245,.12)", primaryTextColor: "#0f172a", primaryBorderColor: "#6d5af5", lineColor: "#5c6780", secondaryColor: "rgba(8,145,178,.10)", tertiaryColor: "rgba(15,23,42,.04)", clusterBkg: "rgba(15,23,42,.03)", clusterBorder: "rgba(15,23,42,.12)", nodeTextColor: "#0f172a", edgeLabelBackground: "#ffffff" },
};
let mermaidLoader: Promise<typeof import("mermaid").default> | null = null;
function loadMermaid() {
  if (!mermaidLoader) mermaidLoader = import("mermaid").then((m) => m.default);
  return mermaidLoader;
}

function Mermaid({ code, streaming }: { code: string; streaming: boolean }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const id = `mmd-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const { resolved } = useTheme();

  useEffect(() => {
    let alive = true;
    const renderId = id;
    if (streaming) return;
    (async () => {
      try {
        const m = await loadMermaid();
        if (!alive) return;
        m.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", fontFamily: "ui-sans-serif, system-ui, Inter, sans-serif", themeVariables: MERMAID_VARS[resolved] });
        const { svg: out } = await m.render(renderId, code);
        if (alive) {
          setSvg(out);
          setErr(null);
        }
      } catch (e) {
        if (alive) setErr(String((e as Error)?.message || e).slice(0, 400));
      }
    })();
    return () => {
      alive = false;
      try {
        document.getElementById(renderId)?.remove();
      } catch {
        /* ignore */
      }
    };
  }, [code, id, streaming, resolved]);

  if (streaming || (!svg && !err)) return <div className="mermaid-box shimmer h-40 grid place-items-center text-[11.5px] text-slate-500">{streaming ? "Writing diagram…" : "Rendering diagram…"}</div>;
  if (err)
    return (
      <div className="mermaid-box">
        <div className="text-[11.5px] text-rose-300/90 mb-1.5 font-semibold">Diagram could not be rendered</div>
        <pre className="mermaid-err">{err}</pre>
      </div>
    );
  return <div className="mermaid-box" dangerouslySetInnerHTML={{ __html: svg ?? "" }} />;
}

/* ───────────────────────── Code block ───────────────────────── */
/** Finished blocks longer than this start clipped to their first lines. */
const AUTO_CLIP_LINES = 30;

export function CodeBlock({ lang, meta, code, children, streaming = false }: { lang: string; meta?: string; code: string; children?: ReactNode; streaming?: boolean }) {
  const ctx = useContext(CodeCtx);
  const info = useMemo(() => parseFence(`${lang} ${meta || ""}`, code), [lang, meta, code]);
  const filename = info.filename;
  const lines = useMemo(() => (code ? code.split("\n").length : 0), [code]);
  const long = lines > AUTO_CLIP_LINES;
  const pulse = ctx.pulse || 0;
  const [wrap, setWrap] = useState(false);
  // `open` = fully expanded. While clipped, the body shows its first lines behind a fade
  // with a "Show" bar. `touched` means the user picked a state for this block: from then
  // on streaming / run events never override it (so "Show" works while the task is running).
  const [open, setOpen] = useState(!streaming && !long);
  const [touched, setTouched] = useState(false);
  const [prevStream, setPrevStream] = useState(streaming);
  const [prevPulse, setPrevPulse] = useState(pulse);
  if (pulse !== prevPulse) {
    setPrevPulse(pulse);
    if (!touched) setOpen(true);
  } else if (streaming !== prevStream) {
    setPrevStream(streaming);
    if (!touched) setOpen(streaming ? false : !long);
  }
  const toggle = () => {
    setTouched(true);
    setOpen((o) => !o);
  };
  const [copied, setCopied] = useState<"" | "t" | "m">("");
  const [preview, setPreview] = useState(false);
  const [saved, setSaved] = useState(false);
  const previewable = ["html", "svg", "markdown", "md"].includes(lang);
  const doCopy = async (kind: "t" | "m") => {
    await copyText(kind === "t" ? code : "```" + lang + "\n" + code + "\n```", kind === "t" ? "Copied as plain text" : "Copied as Markdown");
    setCopied(kind);
    setTimeout(() => setCopied(""), 1400);
  };
  const download = () => {
    const name = filename?.split("/").pop() || `snippet.${extFor(lang)}`;
    downloadBlob(name, code, lang === "html" ? "text/html" : lang === "json" ? "application/json" : "text/plain");
  };
  const save = async () => {
    if (!ctx.save) return toast("Open a chat first to save into its workspace", "info");
    const name = filename || window.prompt("Save to workspace as (relative path):", `snippet.${extFor(lang)}`);
    if (!name) return;
    await ctx.save(name, code);
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };
  if (lang === "mermaid") return <Mermaid code={code} streaming={streaming} />;
  const clip = streaming ? 280 : 380;
  return (
    <div className={cx("codeblock my-3 rounded-2xl overflow-hidden transition fade-up", wrap && "wrap")}>
      <div className="flex items-center gap-1 pl-3 pr-1.5 h-9 bg-white/[.04] text-[11px] text-slate-400">
        {filename ? <FileCode2 className="size-3.5 text-violet-300 shrink-0" /> : <Code2 className="size-3.5 shrink-0" />}
        <span className="font-medium text-slate-300 truncate">{filename || lang || "text"}</span>
        {filename && lang && <span className="badge">{lang}</span>}
        <span className="text-slate-500 ml-1 hidden sm:inline">{lines} lines</span>
        {streaming && <span className="ml-1 inline-flex items-center gap-1 text-violet-300"><span className="size-1.5 rounded-full bg-violet-400 pulse-dot" />writing</span>}
        <div className="flex-1" />
        {previewable && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreview(!preview)} title="Toggle live preview" aria-pressed={preview}>
            {preview ? <Code2 className="size-3.5" /> : <Eye className="size-3.5" />}
            <span className="hidden md:inline">{preview ? "Code" : "Preview"}</span>
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setWrap(!wrap)} title="Toggle line wrap" aria-label="Toggle line wrap" aria-pressed={wrap}><WrapText className={cx("size-3.5", wrap && "text-violet-300")} /></button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => doCopy("t")} title="Copy as plain text">
          {copied === "t" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
          <span className="hidden md:inline">Copy</span>
        </button>
        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => doCopy("m")} title="Copy as Markdown" aria-label="Copy as Markdown">
          {copied === "m" ? <Check className="size-3.5 text-emerald-400" /> : <FileText className="size-3.5" />}
        </button>
        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={download} title="Download file" aria-label="Download file"><Download className="size-3.5" /></button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={save} title="Save to workspace">
          {saved ? <Check className="size-3.5 text-emerald-400" /> : <Save className="size-3.5" />}
          <span className="hidden md:inline">{saved ? "Saved" : "Save"}</span>
        </button>
      </div>
      {preview ? (
        lang === "svg" || lang === "html" ? (
          <iframe title="Code preview" sandbox="allow-scripts" srcDoc={code} className="w-full h-[420px] bg-[#fff]" />
        ) : (
          <div className="p-4 bg-[var(--code-bg-2)]"><Markdown text={code} /></div>
        )
      ) : (
        <div className={cx("relative overflow-auto", !open && "code-fade")} style={!open ? { maxHeight: clip } : undefined}>
          <pre>{children}</pre>
        </div>
      )}
      {!preview && (!open || long || streaming) && (
        <button
          type="button"
          className="w-full h-8 text-[11px] font-medium text-slate-400 hover:text-[color:var(--text)] bg-white/[.03] hover:bg-white/[.06] flex items-center justify-center gap-1.5 border-t border-white/[.05] transition-colors"
          onClick={toggle}
          aria-expanded={open}
          title={open ? "Collapse the code block" : "Expand the code block"}
        >
          <Chevron open={open} className="size-3.5" />
          {open ? "Collapse" : streaming ? `Show ${lines} lines` : `Show all ${lines} lines`}
        </button>
      )}
    </div>
  );
}

/* ───────────────────── Markdown element renderers (module level: stable identities keep each block's state across streaming re-renders) ───────────────────── */

function MdLink({ href, children }: { href?: string; children?: ReactNode }) {
  const external = !!href && /^https?:\/\//i.test(href);
  const safe = !!href && !/^\s*javascript:/i.test(href);
  if (href && /\.(mp4|webm|mov|m4v|ogv)([?#].*)?$/i.test(href))
    return (
      <span className="md-media-card">
        <Play className="size-4 shrink-0 text-violet-300" />
        <a href={href} target="_blank" rel="noreferrer noopener" className="truncate">{children}</a>
        <video src={href} controls preload="metadata" playsInline className="w-40 max-w-[45%] shrink-0 aspect-video object-cover bg-black/20" />
      </span>
    );
  if (href && /\.(mp3|wav|ogg|m4a|aac|flac)([?#].*)?$/i.test(href))
    return (
      <span className="md-media-card">
        <Play className="size-4 shrink-0 text-violet-300" />
        <a href={href} target="_blank" rel="noreferrer noopener" className="truncate">{children}</a>
        <audio src={href} controls preload="metadata" className="flex-1 !h-8 min-w-0" />
      </span>
    );
  return (
    <a href={safe ? href : undefined} target={external ? "_blank" : undefined} rel={external ? "noreferrer noopener" : undefined}>
      {children}
      {external && <ExternalLink className="inline size-3 ml-0.5 opacity-50 align-middle" strokeWidth={2.2} />}
    </a>
  );
}

/* ───────────────────── Responsive image with fallback + lightbox ───────────────────── */
function SmartImage({ src, alt }: { src?: string; alt?: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [zoom, setZoom] = useState(false);
  if (!src) return null;
  if (failed)
    return (
      <span className="inline-flex items-center gap-2 text-[12px] text-slate-400 rounded-lg px-2.5 py-1.5 bg-white/[.04] ring-1 ring-white/[.07]">
        <ImageOff className="size-3.5" /> Image unavailable ·{" "}
        <a href={src} target="_blank" rel="noreferrer noopener" className="underline">
          {alt || src.slice(0, 48)}
        </a>
      </span>
    );
  return (
    <span className="md-figure my-1">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt || ""}
        loading="lazy"
        onError={() => setFailed(true)}
        onLoad={() => setLoaded(true)}
        onClick={() => setZoom(true)}
        className={cx("max-w-full rounded-xl transition group-hover:brightness-105", !loaded && "shimmer min-h-[120px]")}
      />
      {zoom && (
        <div className="lightbox" role="dialog" aria-label="Image preview" onClick={() => setZoom(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt || ""} />
          <button type="button" className="btn btn-sm absolute top-4 right-4 bg-black/60 text-[#fff] hover:bg-black/80" onClick={() => setZoom(false)} aria-label="Close image preview">
            <X className="size-4" />
          </button>
        </div>
      )}
    </span>
  );
}

/* ───────────────────── Table with copy / CSV export ───────────────────── */
function tableGrid(node: Element | undefined): string[][] {
  const out: string[][] = [];
  const rows: ElementContent[] = [];
  const walk = (n: ElementContent) => {
    if (n.type !== "element") return;
    if (n.tagName === "tr") rows.push(n);
    else n.children.forEach(walk);
  };
  node?.children.forEach(walk);
  for (const r of rows) {
    const cells = (r as Element).children.filter((c): c is Element => c.type === "element" && (c.tagName === "td" || c.tagName === "th"));
    out.push(cells.map((c) => hastText(c).replace(/\|/g, "\\|").replace(/\s+/g, " ").trim()));
  }
  return out;
}
function MdTable({ node, children }: { node?: Element; children?: ReactNode }) {
  const grid = useMemo(() => tableGrid(node), [node]);
  const copyMd = () => copyText(grid.map((r) => `| ${r.join(" | ")} |`).join("\n"), "Table copied as Markdown");
  const csv = () => {
    const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
    downloadBlob("table.csv", grid.map((r) => r.map(q).join(",")).join("\n"), "text/csv");
  };
  return (
    <div className="md-table-wrap">
      {grid.length > 1 && (
        <div className="flex items-center gap-1 h-8 px-2 text-[11px] text-slate-500 bg-[var(--inset)]">
          <Table2 className="size-3.5" /> Table · {grid.length - 1} rows
          <span className="flex-1" />
          <button type="button" className="btn btn-ghost btn-sm btn-icon !h-6" onClick={copyMd} title="Copy table as Markdown" aria-label="Copy table as Markdown"><Copy className="size-3" /></button>
          <button type="button" className="btn btn-ghost btn-sm btn-icon !h-6" onClick={csv} title="Download table as CSV" aria-label="Download table as CSV"><FileSpreadsheet className="size-3" /></button>
        </div>
      )}
      <table>{children}</table>
    </div>
  );
}

/* ───────────────────── Code fences ───────────────────── */
function MdPre({ node, children }: { node?: Element; children?: ReactNode }) {
  const ctx = useContext(CodeCtx);
  const src = useContext(SourceCtx);
  const codeEl = node?.children.find((c) => c.type === "element" && c.tagName === "code") as Element | undefined;
  if (!codeEl) return <pre>{children}</pre>;
  const cls: string[] = (codeEl.properties?.className as string[] | undefined) || [];
  const lang = String(cls.find((c) => String(c).startsWith("language-")) || "").replace("language-", "");
  const meta: string | undefined = codeEl.data?.meta ?? undefined;
  const code = hastText(codeEl).replace(/\n$/, "");
  // This block is still being written when the message is streaming, it is the last block
  // in the source and its closing fence has not arrived yet.
  const start = node?.position?.start.offset ?? 0;
  const end = node?.position?.end.offset ?? src.length;
  const tail = src.slice(end);
  const fenced = /^[ \t]*(`{3,}|~{3,})[^\n]*\n/.test(src.slice(start));
  const closed = !fenced || /\n[ \t]*(`{3,}|~{3,})[ \t]*\n?$/.test(src.slice(start, end));
  const streaming = !!ctx.live && tail.trim() === "" && !closed;
  if (lang === "math" || cls.includes("math-display")) return <pre>{children}</pre>;
  return (
    <CodeBlock lang={lang} meta={meta} code={code} streaming={streaming}>
      {children}
    </CodeBlock>
  );
}

const MD_COMPONENTS: Components = { a: MdLink, img: ({ src, alt }) => <SmartImage src={typeof src === "string" ? src : undefined} alt={typeof alt === "string" ? alt : undefined} />, table: MdTable, pre: MdPre };

/* ───────────────────────── Markdown ───────────────────────── */
function MarkdownImpl({ text }: { text: string }) {
  const rehype = useMemo(() => (HAS_HTML.test(text) ? REHYPE_HTML : REHYPE_PLAIN), [text]);
  return (
    <SourceCtx.Provider value={text}>
      <div className="md">
        <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={rehype} components={MD_COMPONENTS}>
          {text}
        </ReactMarkdown>
      </div>
    </SourceCtx.Provider>
  );
}
export const Markdown = memo(MarkdownImpl);
