import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import AdmZip from "adm-zip";
import * as store from "./store";
import { ensureDirs, PUBLISH_DIR, WORKSPACE_ROOT } from "./paths";
import { isServerless } from "./blob";
import { log, errMsg } from "./logbuf";
import type { Chat, Project } from "./types";

export const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "out", ".cache", "__pycache__", ".venv", ".turbo", "coverage", ".lumivane-tmp"]);

export function slugify(s: string) {
  return (s || "project").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "project";
}

/* ───────────── Projects ───────────── */
export async function getProject(id: string): Promise<Project | null> {
  return store.get<Project>("projects", id);
}
export async function listProjects(): Promise<Project[]> {
  const all = await store.list<Project>("projects");
  // Self-heal: a managed workspace whose folder vanished (deleted by hand, a
  // crashed run, a disk cleanup) must not linger as a ghost entry.
  const alive: Project[] = [];
  for (const p of all) {
    if (p.kind === "managed" && !fs.existsSync(/*turbopackIgnore: true*/ p.dir)) {
      log("info", "workspace", `Removing stale workspace record ${p.name} (folder no longer exists)`);
      await store.del("projects", p.id);
      continue;
    }
    alive.push(p);
  }
  return alive;
}

export async function ensureChatProject(chat: Chat): Promise<Project> {
  if (isServerless()) throw new Error("The agent workspace needs a local file system — it is available in the desktop app and in self-hosted installations.");
  ensureDirs();
  if (chat.projectId) {
    const p = await getProject(chat.projectId);
    if (p && fs.existsSync(/*turbopackIgnore: true*/ p.dir)) return p;
  }
  const id = store.uid("prj_");
  const dir = path.join(WORKSPACE_ROOT, `${slugify(chat.title === "New chat" ? "session" : chat.title)}-${id.slice(4, 8)}`);
  fs.mkdirSync(dir, { recursive: true });
  const p: Project = { id, name: path.basename(dir), dir, kind: "managed", chatId: chat.id, createdAt: Date.now() };
  await store.put("projects", id, p);
  chat.projectId = id;
  const cur = await store.get<Chat>("chats", chat.id);
  if (cur) await store.put("chats", chat.id, { ...cur, projectId: id });
  return p;
}

/**
 * Remove everything a chat used locally.
 *  • managed workspace → stop its processes, delete its folder and its record
 *  • local folder      → stop its processes and unlink the record ONLY (the
 *                        user's real files are never touched)
 * Returns what was cleaned so the UI/log can report it.
 */
export async function cleanupProject(id: string): Promise<{ removed: boolean; kind?: string; dir?: string; killed: number; files?: number; bytes?: number }> {
  const p = await getProject(id);
  if (!p) return { removed: false, killed: 0 };
  let killed = 0;
  const t = terms.get(p.id);
  if (t) {
    for (const proc of [...t.procs.values()]) {
      if (proc.exited != null) continue;
      try {
        if (process.platform !== "win32" && proc.pid) process.kill(-proc.pid, "SIGTERM");
        else proc.child.kill();
        killed++;
      } catch {
        /* already gone */
      }
    }
    t.procs.clear();
    t.chunks = [];
    t.size = 0;
    terms.delete(p.id);
  }
  const out: { removed: boolean; kind?: string; dir?: string; killed: number; files?: number; bytes?: number } = { removed: true, kind: p.kind, dir: p.dir, killed };
  if (p.kind === "managed") {
    try {
      const st = dirSize(p);
      out.files = st.files;
      out.bytes = st.bytes;
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(/*turbopackIgnore: true*/ p.dir, { recursive: true, force: true });
    } catch (e) {
      log("warn", "workspace", `Could not delete workspace ${p.dir}`, errMsg(e));
    }
  }
  await store.del("projects", p.id);
  return out;
}

export async function addLocalProject(dir: string, chatId?: string): Promise<Project> {
  const abs = path.resolve(dir);
  if (!fs.existsSync(/*turbopackIgnore: true*/ abs) || !fs.statSync(/*turbopackIgnore: true*/ abs).isDirectory()) throw new Error(`Not a directory: ${abs}`);
  const existing = (await listProjects()).find((p) => p.dir === abs);
  const p: Project = existing ? { ...existing, chatId: chatId ?? existing.chatId } : { id: store.uid("prj_"), name: path.basename(abs) || abs, dir: abs, kind: "local", chatId, createdAt: Date.now() };
  await store.put("projects", p.id, p);
  return p;
}

export function resolveIn(p: Project, rel: string) {
  const abs = path.resolve(p.dir, rel || ".");
  if (abs !== p.dir && !abs.startsWith(p.dir + path.sep)) throw new Error(`Path escapes the project directory: ${rel}`);
  return abs;
}
const relOf = (p: Project, abs: string) => path.relative(p.dir, abs).split(path.sep).join("/");

/* ───────────── File ops ───────────── */
export interface Entry {
  name: string;
  path: string;
  dir: boolean;
  size: number;
  mtime: number;
}

/**
 * Detect where the actual application lives inside the workspace.
 * Agents sometimes scaffold into a nested folder (e.g. `my-app/`); the
 * workspace then points at the parent so the file tree, editor and preview
 * all stay on the real project.
 */
export function detectAppRoot(p: Project): string {
  const hasPkg = (d: string) => fs.existsSync(/*turbopackIgnore: true*/ path.join(d, "package.json"));
  if (hasPkg(p.dir)) return "";
  let candidates: string[] = [];
  try {
    candidates = fs
      .readdirSync(p.dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith(".") && !SKIP_DIRS.has(d.name))
      .map((d) => d.name)
      .filter((n) => hasPkg(path.join(p.dir, n)));
  } catch {
    return "";
  }
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    // Prefer the folder with the most source files (the real app).
    const scored = candidates
      .map((n) => ({ n, files: walk({ ...p, dir: path.join(p.dir, n) }, "", { maxFiles: 400 }).length }))
      .sort((a, b) => b.files - a.files);
    if (scored[0] && scored[0].files > 0) return scored[0].n;
  }
  return "";
}

export function listDir(p: Project, rel = ""): Entry[] {
  const abs = resolveIn(p, rel);
  if (!fs.existsSync(/*turbopackIgnore: true*/ abs)) return [];
  const out: Entry[] = [];
  for (const d of fs.readdirSync(/*turbopackIgnore: true*/ abs, { withFileTypes: true })) {
    if (d.name === ".git") continue;
    try {
      const st = fs.statSync(path.join(/*turbopackIgnore: true*/ abs, d.name));
      out.push({ name: d.name, path: relOf(p, path.join(/*turbopackIgnore: true*/ abs, d.name)), dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs });
    } catch {
      /* broken symlink */
    }
  }
  return out.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

export function walk(p: Project, rel = "", opts: { maxFiles?: number; maxDepth?: number; skip?: boolean } = {}): string[] {
  const out: string[] = [];
  const max = opts.maxFiles ?? 5000;
  const rec = (abs: string, depth: number) => {
    if (out.length >= max || depth > (opts.maxDepth ?? 12)) return;
    let ents: fs.Dirent[] = [];
    try {
      ents = fs.readdirSync(/*turbopackIgnore: true*/ abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of ents.sort((a, b) => a.name.localeCompare(b.name))) {
      if (d.name === ".git" || (opts.skip !== false && SKIP_DIRS.has(d.name))) continue;
      const full = path.join(abs, d.name);
      if (d.isDirectory()) rec(full, depth + 1);
      else if (d.isFile()) out.push(relOf(p, full));
      if (out.length >= max) return;
    }
  };
  rec(resolveIn(p, rel), 0);
  return out;
}

export function isBinary(buf: Buffer) {
  const n = Math.min(buf.length, 4000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

export function readText(p: Project, rel: string, maxBytes = 2_000_000) {
  const abs = resolveIn(p, rel);
  const st = fs.statSync(/*turbopackIgnore: true*/ abs);
  if (st.isDirectory()) throw new Error("Is a directory: " + rel);
  const fd = fs.openSync(/*turbopackIgnore: true*/ abs, "r");
  try {
    const len = Math.min(st.size, maxBytes);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, 0);
    const binary = isBinary(buf);
    return { content: binary ? "" : buf.toString("utf8"), binary, size: st.size, truncated: st.size > maxBytes, mtime: st.mtimeMs };
  } finally {
    fs.closeSync(fd);
  }
}

export function writeText(p: Project, rel: string, content: string | Buffer) {
  const abs = resolveIn(p, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return abs;
}
export function exists(p: Project, rel: string) {
  try {
    return fs.existsSync(/*turbopackIgnore: true*/ resolveIn(p, rel));
  } catch {
    return false;
  }
}
export function removePath(p: Project, rel: string) {
  const abs = resolveIn(p, rel);
  if (abs === p.dir) throw new Error("Cannot delete the project root");
  fs.rmSync(abs, { recursive: true, force: true });
}
export function movePath(p: Project, from: string, to: string) {
  const a = resolveIn(p, from);
  const b = resolveIn(p, to);
  fs.mkdirSync(path.dirname(b), { recursive: true });
  fs.renameSync(a, b);
}

export function grep(p: Project, pattern: string, sub = "", include = "", max = 200) {
  let re: RegExp;
  try {
    re = new RegExp(pattern, "i");
  } catch {
    re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
  const inc = include ? new RegExp("^" + include.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$") : null;
  const out: string[] = [];
  for (const f of walk(p, sub, { maxFiles: 3000 })) {
    if (inc && !inc.test(path.basename(f))) continue;
    try {
      const abs = resolveIn(p, f);
      if (fs.statSync(/*turbopackIgnore: true*/ abs).size > 1_500_000) continue;
      const buf = fs.readFileSync(/*turbopackIgnore: true*/ abs);
      if (isBinary(buf)) continue;
      const lines = buf.toString("utf8").split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (re.test(lines[i])) {
          out.push(`${f}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
          if (out.length >= max) return out;
        }
      }
    } catch {
      /* skip */
    }
  }
  return out;
}

/** Apply SEARCH/REPLACE blocks. */
export function applyDiff(content: string, diff: string): { content: string; applied: number; errors: string[] } {
  const re = /<<<<<<<\s*SEARCH\r?\n([\s\S]*?)\r?\n?=======\r?\n([\s\S]*?)\r?\n?>>>>>>>\s*REPLACE/g;
  let m: RegExpExecArray | null;
  let out = content;
  let applied = 0;
  const errors: string[] = [];
  let n = 0;
  while ((m = re.exec(diff))) {
    n++;
    const search = m[1];
    const rep = m[2];
    if (!search.trim()) {
      out = out + (out.endsWith("\n") || !out ? "" : "\n") + rep;
      applied++;
      continue;
    }
    const idx = out.indexOf(search);
    if (idx >= 0) {
      out = out.slice(0, idx) + rep + out.slice(idx + search.length);
      applied++;
      continue;
    }
    // whitespace-tolerant line match
    const lines = out.split("\n");
    const sl = search.split("\n").map((l) => l.trim());
    let found = -1;
    for (let i = 0; i + sl.length <= lines.length; i++) {
      let ok = true;
      for (let j = 0; j < sl.length; j++) if (lines[i + j].trim() !== sl[j]) { ok = false; break; }
      if (ok) { found = i; break; }
    }
    if (found >= 0) {
      lines.splice(found, sl.length, ...rep.split("\n"));
      out = lines.join("\n");
      applied++;
    } else errors.push(`Block ${n}: SEARCH text not found. First line: "${search.split("\n")[0].slice(0, 100)}". Re-read the file with read_file and retry with exact text.`);
  }
  if (!n) errors.push("No valid SEARCH/REPLACE blocks found. Use:\n<<<<<<< SEARCH\n(old text)\n=======\n(new text)\n>>>>>>> REPLACE");
  return { content: out, applied, errors };
}

export function miniDiff(a: string, b: string, maxLines = 60) {
  const A = a.split("\n");
  const B = b.split("\n");
  let s = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let e = 0;
  while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const rem = A.slice(s, A.length - e);
  const add = B.slice(s, B.length - e);
  const lines = [`@@ line ${s + 1} @@`, ...rem.map((l) => "- " + l), ...add.map((l) => "+ " + l)];
  return lines.length > maxLines ? lines.slice(0, maxLines).join("\n") + `\n… (${lines.length - maxLines} more lines)` : lines.join("\n");
}

/* ───────────── Archives ───────────── */
export function createArchive(p: Project, paths: string[], name: string) {
  const zip = new AdmZip();
  const addRel = (rel: string) => {
    const abs = resolveIn(p, rel);
    if (!fs.existsSync(/*turbopackIgnore: true*/ abs)) return;
    if (fs.statSync(/*turbopackIgnore: true*/ abs).isDirectory()) {
      for (const f of walk(p, rel, { maxFiles: 8000 })) zip.addLocalFile(resolveIn(p, f), path.dirname(f) === "." ? "" : path.dirname(f));
    } else zip.addLocalFile(abs, path.dirname(rel) === "." ? "" : path.dirname(rel));
  };
  for (const r of paths.length ? paths : ["."]) addRel(r.trim());
  const base = slugify(name.replace(/\.zip$/i, "")) || "archive";
  const rel = `exports/${base}.zip`;
  writeText(p, rel, zip.toBuffer());
  return { rel, size: fs.statSync(/*turbopackIgnore: true*/ resolveIn(p, rel)).size, entries: zip.getEntries().length };
}

export function zipBuffer(p: Project, rel = "") {
  const zip = new AdmZip();
  const abs = resolveIn(p, rel);
  if (fs.statSync(/*turbopackIgnore: true*/ abs).isFile()) zip.addLocalFile(abs);
  else for (const f of walk(p, rel, { maxFiles: 20000 })) zip.addLocalFile(resolveIn(p, f), path.dirname(f) === "." ? "" : path.dirname(f));
  return zip.toBuffer();
}

export async function extractArchive(p: Project, rel: string, destRel: string): Promise<string[]> {
  const abs = resolveIn(p, rel);
  const dest = resolveIn(p, destRel);
  fs.mkdirSync(dest, { recursive: true });
  const out: string[] = [];
  if (/\.zip$/i.test(abs)) {
    const zip = new AdmZip(abs);
    for (const e of zip.getEntries()) {
      const target = path.resolve(dest, e.entryName);
      if (!target.startsWith(dest + path.sep) && target !== dest) continue; // zip-slip guard
      if (e.isDirectory) fs.mkdirSync(target, { recursive: true });
      else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, e.getData());
        out.push(relOf(p, target));
      }
    }
  } else if (/\.(tar|tgz|tar\.gz|tar\.bz2|tar\.xz)$/i.test(abs)) {
    await new Promise<void>((res, rej) => {
      const c = spawn("tar", ["-xf", abs, "-C", dest]);
      c.on("exit", (code) => (code === 0 ? res() : rej(new Error("tar exited " + code))));
      c.on("error", rej);
    });
    out.push(...walk(p, destRel, { maxFiles: 2000, skip: false }));
  } else throw new Error("Unsupported archive type (zip, tar, tgz supported)");
  return out;
}

/* ───────────── Publish ───────────── */
export function publishDir(p: Project, rel: string, slug: string) {
  const src = resolveIn(p, rel || ".");
  if (!fs.existsSync(/*turbopackIgnore: true*/ path.join(src, "index.html"))) throw new Error(`No index.html in '${rel || "."}'. Build a static site first (e.g. Next.js output:'export' → out/).`);
  const dest = path.join(PUBLISH_DIR, slug);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true, filter: (s) => !/node_modules|\.git(\/|$)/.test(s) });
  return `/p/${slug}/`;
}

/* ───────────── Terminal ───────────── */
export interface Proc {
  pid: number;
  cmd: string;
  startedAt: number;
  ports: number[];
  exited?: number | null;
  child: ChildProcess;
}
interface Term {
  seq: number;
  chunks: { n: number; t: string }[];
  size: number;
  listeners: Set<(c: { n: number; t: string }) => void>;
  procs: Map<number, Proc>;
}
const g = globalThis as typeof globalThis & { __lmvTerms?: Map<string, Term> };
const terms = (g.__lmvTerms ??= new Map());

export function term(projectId: string): Term {
  let t = terms.get(projectId);
  if (!t) {
    t = { seq: 0, chunks: [], size: 0, listeners: new Set(), procs: new Map() };
    terms.set(projectId, t);
  }
  return t;
}

export function termWrite(projectId: string, text: string) {
  const t = term(projectId);
  const c = { n: ++t.seq, t: text };
  t.chunks.push(c);
  t.size += text.length;
  while (t.size > 400_000 && t.chunks.length > 1) t.size -= t.chunks.shift()!.t.length;
  t.listeners.forEach((l) => l(c));
}

export function shellEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of ["NODE_ENV", "PORT", "DATABASE_URL", "HOSTNAME", "NEXT_RUNTIME", "__NEXT_PRIVATE_ORIGIN", "NEXT_DEPLOYMENT_ID"]) delete env[k];
  for (const k of Object.keys(env)) if (k.startsWith("__NEXT") || k.startsWith("NEXT_PRIVATE")) delete env[k];
  Object.assign(env, { NODE_ENV: "development", FORCE_COLOR: "0", NO_COLOR: "1", TERM: "dumb", BROWSER: "none", NEXT_TELEMETRY_DISABLED: "1", npm_config_yes: "true", npm_config_fund: "false", npm_config_audit: "false", npm_config_update_notifier: "false", DEBIAN_FRONTEND: "noninteractive", GIT_TERMINAL_PROMPT: "0", CI: "1" });
  return env;
}

const DANGEROUS = /(^|[;&|]\s*)(sudo\s+)?rm\s+(-[a-z]*r[a-z]*f?|-rf|-fr)\s+(\/|~|\$HOME|\/\*)(\s|$)|mkfs\.|:\(\)\s*\{|dd\s+if=.*of=\/dev\/|shutdown|reboot|>\s*\/dev\/sd/;
export interface Artifact {
  path: string;
  size: number;
  mtime: number;
  ext: string;
  kind: "code" | "doc" | "image" | "video" | "data" | "other";
  lines?: number;
}
const CODE_EXT = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "vue", "svelte", "py", "rb", "go", "rs", "java", "kt", "c", "cpp", "h", "cs", "php", "sh", "bash", "zsh", "ps1", "sql", "css", "scss", "less", "html", "htm"]);
const DOC_EXT = new Set(["md", "mdx", "txt", "rst", "adoc", "org"]);
const DATA_EXT = new Set(["json", "yaml", "yml", "toml", "xml", "csv", "env", "ini", "lock", "svg"]);
const IMG_EXT = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif", "ico"]);
const VID_EXT = new Set(["mp4", "webm", "mov", "mkv", "avi"]);

/**
 * Every file the agent can show as a first-class artifact: source code,
 * documents, images and videos. Sorted by modification time (newest first).
 */
export function listArtifacts(p: Project, limit = 300): Artifact[] {
  const out: Artifact[] = [];
  const root = resolveIn(p, "");
  const stack: string[] = [""];
  while (stack.length && out.length < limit * 4) {
    const rel = stack.pop()!;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(/*turbopackIgnore: true*/ path.join(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith(".")) continue;
        stack.push(r);
        continue;
      }
      if (!e.isFile()) continue;
      let st: fs.Stats;
      try {
        st = fs.statSync(/*turbopackIgnore: true*/ path.join(root, r));
      } catch {
        continue;
      }
      if (st.size > 5_000_000) continue;
      const ext = (e.name.split(".").pop() || "").toLowerCase();
      const kind: Artifact["kind"] = CODE_EXT.has(ext) ? "code" : DOC_EXT.has(ext) ? "doc" : IMG_EXT.has(ext) ? "image" : VID_EXT.has(ext) ? "video" : DATA_EXT.has(ext) ? "data" : "other";
      if (kind === "other" && ext !== "lock" && !e.name.startsWith(".")) continue;
      let lines: number | undefined;
      if (kind === "code" || kind === "doc") {
        try {
          const txt = fs.readFileSync(/*turbopackIgnore: true*/ path.join(root, r), "utf8");
          if (txt.length > 400_000) continue;
          lines = txt.split("\n").length;
        } catch {
          /* binary-ish */
        }
      }
      out.push({ path: r, size: st.size, mtime: st.mtimeMs, ext, kind, lines });
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
}

export function isDangerous(cmd: string) {
  return DANGEROUS.test(cmd);
}

/**
 * Commands that download/install packages or toolchains onto the machine.
 * These ALWAYS require an explicit user decision — they are never covered by
 * "auto-approve edits", the permission timeout, or a project's allow-all flag.
 */
const INSTALL_PATTERNS: RegExp[] = [
  /\b(npm|pnpm|yarn|bun)\s+(install|i|ci|add|update|up|upgrade|create|init|dlx)\b/i,
  /\bnpm\s+exec\b/i,
  /\bpip3?\s+install\b/i,
  /\bpython3?\s+-m\s+pip\s+install\b/i,
  /\buv\s+(pip\s+)?(install|add|tool\s+install)\b/i,
  /\bpoetry\s+(install|add|update)\b/i,
  /\bconda\s+(install|create)\b/i,
  /\bcargo\s+(install|add|fetch)\b/i,
  /\bgo\s+(install|get)\b/i,
  /\bgem\s+install\b/i,
  /\bcomposer\s+(install|require|update)\b/i,
  /\bdotnet\s+(restore|add|tool\s+install)\b/i,
  /\bdeno\s+install\b/i,
  /\bapt(-get)?\s+(install|upgrade)\b/i,
  /\bbrew\s+(install|upgrade|tap)\b/i,
  /\bchoco\s+install\b/i,
  /\bwinget\s+install\b/i,
  /\bscoop\s+install\b/i,
  // npx only when it actually fetches a package (not when it runs a local binary)
  /\bnpx\s+(-y|--yes|--package|-p)\b/i,
  /\bnpx\s+(@?[\w.-]+\/)?create-[\w-]+/i,
  /\bnpx\s+[\w@./-]+@[\w.^~*-]+/i,
  /\bgit\s+clone\b/i,
  /\bcurl\s+[^|;&]*\|\s*(sudo\s+)?(ba)?sh\b/i,
];
export function isInstallCommand(cmd: string): boolean {
  return INSTALL_PATTERNS.some((r) => r.test(cmd));
}

export interface CmdResult {
  output: string;
  code: number | null;
  pid: number;
  background: boolean;
  ports: number[];
  timedOut?: boolean;
  stillRunning?: boolean;
}

/**
 * Shell used for workspace commands.
 * The agent protocol is POSIX/bash oriented, so on Windows we prefer Git Bash
 * (or WSL's sh) when present and fall back to cmd.exe otherwise.
 */
export function shellFor(): { file: string; args: string[] } {
  if (process.platform !== "win32") {
    for (const c of ["/bin/bash", "/usr/bin/bash", "/bin/sh"]) if (fs.existsSync(/*turbopackIgnore: true*/ c)) return { file: c, args: ["-lc"] };
    return { file: "/bin/sh", args: ["-lc"] };
  }
  const candidates = [
    process.env.LUMIVANE_BASH,
    "C:/Program Files/Git/bin/bash.exe",
    "C:/Program Files (x86)/Git/bin/bash.exe",
    "C:/Program Files/Git/usr/bin/bash.exe",
  ].filter(Boolean) as string[];
  for (const c of candidates) if (c && fs.existsSync(/*turbopackIgnore: true*/ c)) return { file: c, args: ["-lc"] };
  const sysRoot = process.env.SystemRoot || "C:/Windows";
  const comspec = path.join(sysRoot, "System32", "cmd.exe");
  return { file: fs.existsSync(/*turbopackIgnore: true*/ comspec) ? comspec : "cmd.exe", args: ["/d", "/s", "/c"] };
}

export function runCommand(
  p: Project,
  cmd: string,
  o: { cwd?: string; timeoutSec?: number; background?: boolean; signal?: AbortSignal; onData?: (s: string) => void; bgWaitMs?: number } = {},
): Promise<CmdResult> {
  const cwd = o.cwd ? resolveIn(p, o.cwd) : p.dir;
  fs.mkdirSync(cwd, { recursive: true });
  const t = term(p.id);
  termWrite(p.id, `\x1b[36m$ ${cmd}\x1b[0m\r\n`);
  const win = process.platform === "win32";
  const sh = shellFor();
  const child = spawn(/*turbopackIgnore: true*/ sh.file, [...sh.args, cmd], { cwd, shell: false, env: shellEnv(), detached: !win, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const proc: Proc = { pid: child.pid || 0, cmd, startedAt: Date.now(), ports: [], child };
  t.procs.set(proc.pid, proc);
  let out = "";
  const OUT_CAP = 300_000;
  const onChunk = (b: Buffer) => {
    const s = b.toString("utf8");
    out += s;
    if (out.length > OUT_CAP) out = out.slice(-OUT_CAP);
    termWrite(p.id, s.replace(/\r?\n/g, "\r\n"));
    o.onData?.(s);
    for (const m of s.matchAll(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::\]|\[::1\]):(\d{3,5})/g)) {
      const port = Number(m[1]);
      if (!proc.ports.includes(port)) proc.ports.push(port);
    }
  };
  child.stdout?.on("data", onChunk);
  child.stderr?.on("data", onChunk);
  const kill = () => {
    try {
      if (!win && proc.pid) process.kill(-proc.pid, "SIGTERM");
      else child.kill();
    } catch {
      /* gone */
    }
    setTimeout(() => {
      try {
        if (!win && proc.pid) process.kill(-proc.pid, "SIGKILL");
      } catch {
        /* gone */
      }
    }, 4000);
  };
  return new Promise<CmdResult>((resolve) => {
    let done = false;
    const finish = (r: Partial<CmdResult>) => {
      if (done) return;
      done = true;
      clearTimeout(tm);
      clearTimeout(bg);
      o.signal?.removeEventListener("abort", onAbort);
      resolve({ output: out, code: null, pid: proc.pid, background: !!o.background, ports: proc.ports, ...r });
    };
    child.on("error", (e) => {
      termWrite(p.id, `\x1b[31m${e.message}\x1b[0m\r\n`);
      out += e.message;
      finish({ code: -1 });
    });
    child.on("exit", (code) => {
      proc.exited = code;
      termWrite(p.id, `\x1b[${code === 0 ? "32" : "31"}m[exit ${code}]\x1b[0m\r\n`);
      setTimeout(() => t.procs.delete(proc.pid), 60_000);
      finish({ code });
    });
    const onAbort = () => {
      kill();
      finish({ code: null, timedOut: false, output: out + "\n[command aborted by user]" });
    };
    o.signal?.addEventListener("abort", onAbort);
    const tm = setTimeout(() => {
      kill();
      termWrite(p.id, `\x1b[31m[timeout after ${o.timeoutSec ?? 1800}s]\x1b[0m\r\n`);
      finish({ code: null, timedOut: true });
    }, (o.timeoutSec ?? 1800) * 1000);
    const bg = o.background
      ? setTimeout(() => finish({ stillRunning: true, code: null }), o.bgWaitMs ?? 7000)
      : (undefined as unknown as ReturnType<typeof setTimeout>);
  });
}

export function killProc(projectId: string, pid: number) {
  const pr = term(projectId).procs.get(pid);
  if (!pr) return false;
  try {
    if (process.platform !== "win32") process.kill(-pid, "SIGTERM");
    else pr.child.kill();
  } catch {
    /* gone */
  }
  return true;
}

export function listProcs(projectId: string) {
  return [...term(projectId).procs.values()].map((x) => ({ pid: x.pid, cmd: x.cmd, startedAt: x.startedAt, ports: x.ports, exited: x.exited }));
}

export function dirSize(p: Project): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const CAP = 40_000; // keep the walk bounded on huge dependency trees
  const rec = (dir: string, d: number) => {
    if (d > 8 || files > CAP) return;
    try {
      for (const e of fs.readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true })) {
        if (e.name === ".git" || files > CAP) continue;
        const f = path.join(dir, e.name);
        if (e.isDirectory()) rec(f, d + 1);
        else {
          files++;
          try {
            bytes += fs.statSync(/*turbopackIgnore: true*/ f).size;
          } catch {
            /* transient */
          }
        }
      }
    } catch {
      /* ignore */
    }
  };
  rec(p.dir, 0);
  return { files, bytes };
}
