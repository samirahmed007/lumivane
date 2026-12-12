import fs from "node:fs";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import AdmZip from "adm-zip";
import * as store from "./store";
import { ensureDirs, PUBLISH_DIR, WORKSPACE_ROOT } from "./paths";
import { isServerless, mediaDriver } from "./blob";
import { activeBridge, runOnBridge } from "./bridge";
import * as cloudfs from "./cloudfs";
import { log, errMsg } from "./logbuf";
import type { Chat, Project } from "./types";

export const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "out", ".cache", "__pycache__", ".venv", ".turbo", "coverage", ".lumivane-tmp"]);

/** Shown when a feature needs a file system and neither the cloud nor a machine can provide one. */
export const NO_MACHINE =
  "This feature needs a file system. On a cloud instance the workspace lives in the cloud (files in the media store, commands in the container). To work on your own computer, start the Lumivane connector there.";

/** Where the files of a project live. */
export type Backend = "local" | "cloud" | "bridge";

export function projectBackend(p: Project): Backend {
  if (p.bridge) return "bridge";
  if (p.kind === "cloud") return "cloud";
  return "local";
}

/** The absolute path of a file — on the machine that owns the project. */
function machinePath(p: Project, rel: string) {
  const dir = p.dir.replace(/[\\/]+$/, "");
  const clean = String(rel || "")
    .replace(/\\/g, "/")
    .split("/")
    .filter((s) => s && s !== "." && s !== "..")
    .join("/");
  return clean ? `${dir}/${clean}` : dir;
}

/** The path of a file relative to the project root (machine paths use "/"). */
function relOfMachine(p: Project, abs: string) {
  const d = p.dir.replace(/\\/g, "/").replace(/\/+$/, "");
  const a = String(abs).replace(/\\/g, "/");
  return a.startsWith(d + "/") ? a.slice(d.length + 1) : a;
}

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
  // Cloud workspaces and projects on a connected machine are kept: those live
  // somewhere else and the machine may simply be offline right now.
  const alive: Project[] = [];
  for (const p of all) {
    if (p.kind === "managed" && !p.bridge && !fs.existsSync(/*turbopackIgnore: true*/ p.dir)) {
      log("info", "workspace", `Removing stale workspace record ${p.name} (folder no longer exists)`);
      await store.del("projects", p.id);
      continue;
    }
    alive.push(p);
  }
  return alive;
}

/**
 * The workspace of a chat.
 *
 *  • self-hosted / desktop → a folder on the disk of that machine
 *  • cloud                → files in the media store, commands in the container
 *  • cloud + connector    → a folder on the connected machine
 */
export async function ensureChatProject(chat: Chat): Promise<Project> {
  const bridge = isServerless() ? await activeBridge() : null;
  // A cloud deployment gets a workspace of its own: the files live in the media
  // store, the commands run inside the container. Only when there is no store
  // at all is there nothing to work with.
  const cloudOk = mediaDriver() === "blob" || !!process.env.LUMIVANE_CLOUD_WORKSPACE;
  if (isServerless() && !bridge && !cloudOk) {
    throw new Error(NO_MACHINE);
  }
  if (!isServerless()) ensureDirs();
  if (chat.projectId) {
    const p = await getProject(chat.projectId);
    if (p && (await projectAlive(p))) return p;
  }
  const id = store.uid("prj_");
  const name = `${slugify(chat.title === "New chat" ? "session" : chat.title)}-${id.slice(4, 8)}`;
  let p: Project;
  if (bridge) {
    // A folder on the connected machine.
    const root = bridge.workspaceRoot || path.join(homedirOf(bridge), "lumivane-workspace");
    const dir = `${root.replace(/\\/g, "/").replace(/\/+$/, "")}/${name}`;
    await runOnBridge(bridge.id, "mkdir.workspace", { path: dir });
    p = { id, name, dir, kind: "managed", chatId: chat.id, createdAt: Date.now(), bridge: bridge.id, machine: bridge.name };
  } else if (isServerless()) {
    // The cloud workspace: the files live in the media store.
    p = { id, name, dir: `cloud://${id}`, kind: "cloud", chatId: chat.id, createdAt: Date.now() };
  } else {
    const dir = path.join(WORKSPACE_ROOT, name);
    fs.mkdirSync(dir, { recursive: true });
    p = { id, name: path.basename(dir), dir, kind: "managed", chatId: chat.id, createdAt: Date.now() };
  }
  await store.put("projects", id, p);
  chat.projectId = id;
  const cur = await store.get<Chat>("chats", chat.id);
  if (cur) await store.put("chats", chat.id, { ...cur, projectId: id });
  return p;
}

/** The home folder of the connected machine (best effort). */
function homedirOf(bridge: { workspaceRoot?: string }): string {
  return bridge.workspaceRoot ? path.dirname(bridge.workspaceRoot) : os.homedir();
}

/** Does the folder of a project still exist? */
export async function projectAlive(p: Project): Promise<boolean> {
  if (p.kind === "cloud") return true;
  if (p.bridge) {
    try {
      const r = await runOnBridge<{ exists: boolean }>(p.bridge, "fs.stat", { path: p.dir });
      return !!r.exists;
    } catch {
      return false;
    }
  }
  return fs.existsSync(/*turbopackIgnore: true*/ p.dir);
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
  if (p.kind === "managed" || p.kind === "cloud") {
    try {
      const st = await dirSize(p);
      out.files = st.files;
      out.bytes = st.bytes;
    } catch {
      /* ignore */
    }
    try {
      if (p.bridge) await runOnBridge(p.bridge, "fs.delete", { path: p.dir, recursive: true });
      else if (p.kind === "cloud") await cloudfs.cloudDeleteFolder(p.id, "");
      else fs.rmSync(/*turbopackIgnore: true*/ p.dir, { recursive: true, force: true });
      await store.del("ws_manifest", p.id);
    } catch (e) {
      log("warn", "workspace", `Could not delete workspace ${p.dir}`, errMsg(e));
    }
  }
  await store.del("projects", p.id);
  return out;
}

/**
 * Open a folder of the user.
 * On a local installation the path is on this machine. On a cloud instance the
 * path belongs to the computer with the connector — without it the folder
 * cannot be reached.
 */
export async function addLocalProject(dir: string, chatId?: string): Promise<Project> {
  const raw = String(dir || "").trim();
  if (!raw) throw new Error("No folder was given.");
  const bridge = isServerless() ? await activeBridge() : null;
  if (isServerless() && !bridge) throw new Error("Opening a folder of your computer needs the Lumivane connector. Start it on your machine, then try again.");
  if (bridge) {
    // The folder lives on the connected machine.
    const abs = raw.replace(/\\/g, "/");
    const st = await runOnBridge<{ exists: boolean; type: string }>(bridge.id, "fs.stat", { path: abs });
    if (!st.exists || st.type !== "dir") throw new Error(`Not a directory: ${raw}`);
    const existing = (await listProjects()).find((p) => p.bridge === bridge.id && p.dir.replace(/\\/g, "/").replace(/\/+$/, "") === abs.replace(/\/+$/, ""));
    const p: Project = existing
      ? { ...existing, chatId: chatId ?? existing.chatId }
      : { id: store.uid("prj_"), name: abs.split("/").filter(Boolean).pop() || abs, dir: abs, kind: "local", chatId, createdAt: Date.now(), bridge: bridge.id, machine: bridge.name };
    await store.put("projects", p.id, p);
    return p;
  }
  const abs = path.resolve(raw);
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

/** Create a folder inside the project (on the machine that owns it). */
export async function mkdir(p: Project, rel: string): Promise<void> {
  if (p.bridge) {
    await runOnBridge(p.bridge, "fs.mkdir", { path: machinePath(p, rel) });
    return;
  }
  if (p.kind === "cloud") {
    // Blob stores have no folders: a folder exists as soon as a file is in it.
    await cloudfs.cloudWrite(p.id, `${String(rel || ".").replace(/\/+$/, "")}/.keep`, "");
    return;
  }
  fs.mkdirSync(resolveIn(p, rel), { recursive: true });
}

/** Does the file exist, and is it a folder? */
export async function statFile(p: Project, rel: string): Promise<{ exists: boolean; dir: boolean; size: number; mtime: number }> {
  if (p.bridge) {
    try {
      const r = await runOnBridge<{ exists: boolean; type: string; size: number; mtime: number }>(p.bridge, "fs.stat", { path: machinePath(p, rel) });
      return { exists: !!r.exists, dir: r.type === "dir", size: r.size || 0, mtime: r.mtime || 0 };
    } catch {
      return { exists: false, dir: false, size: 0, mtime: 0 };
    }
  }
  if (p.kind === "cloud") {
    const files = await cloudfs.cloudList(p.id, rel);
    const base = String(rel || "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
    const exact = files.find((f) => f.path === base);
    if (exact) return { exists: true, dir: false, size: exact.size, mtime: exact.mtime };
    return { exists: files.length > 0, dir: files.length > 0, size: 0, mtime: files[0]?.mtime || 0 };
  }
  try {
    const abs = resolveIn(p, rel);
    const st = fs.statSync(/*turbopackIgnore: true*/ abs);
    return { exists: true, dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs };
  } catch {
    return { exists: false, dir: false, size: 0, mtime: 0 };
  }
}

/** Read a file as raw bytes (images, archives, …). */
export async function readBinary(p: Project, rel: string, maxBytes = 25_000_000): Promise<Buffer | null> {
  if (p.bridge) {
    try {
      const r = await runOnBridge<{ data: string; size: number }>(p.bridge, "fs.read", { path: machinePath(p, rel), maxBytes });
      return Buffer.from(r.data || "", "base64");
    } catch {
      return null;
    }
  }
  if (p.kind === "cloud") {
    const r = await cloudfs.cloudRead(p.id, rel);
    return r ? r.data : null;
  }
  try {
    const abs = resolveIn(p, rel);
    const st = fs.statSync(/*turbopackIgnore: true*/ abs);
    if (!st.isFile()) return null;
    const len = Math.min(st.size, maxBytes);
    const buf = Buffer.alloc(len);
    const fd = fs.openSync(/*turbopackIgnore: true*/ abs, "r");
    try {
      fs.readSync(fd, buf, 0, len, 0);
    } finally {
      fs.closeSync(fd);
    }
    return buf;
  } catch {
    return null;
  }
}

/** Is a dependency folder installed inside the project? */
export async function hasNodeModules(p: Project, appRoot = ""): Promise<boolean> {
  if (p.bridge) {
    try {
      const r = await runOnBridge<{ exists: boolean }>(p.bridge, "fs.stat", { path: machinePath(p, appRoot ? `${appRoot}/node_modules` : "node_modules") });
      return !!r.exists;
    } catch {
      return false;
    }
  }
  if (p.kind === "cloud") {
    const files = await cloudfs.cloudList(p.id, "");
    const prefix = appRoot ? `${appRoot}/node_modules/` : "node_modules/";
    return files.some((f) => f.path.startsWith(prefix));
  }
  const dir = p.dir;
  return fs.existsSync(/*turbopackIgnore: true*/ path.join(appRoot ? path.join(dir, appRoot) : dir, "node_modules"));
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
export async function detectAppRoot(p: Project): Promise<string> {
  if (p.bridge) {
    try {
      const r = await runOnBridge<{ root: string }>(p.bridge, "app.detect", { path: p.dir });
      return r.root || "";
    } catch {
      return "";
    }
  }
  if (p.kind === "cloud") {
    const entries = await cloudfs.cloudBrowse(p.id, "");
    if (entries.some((e) => e.name === "package.json" && !e.dir)) return "";
    const candidates = entries.filter((e) => e.dir && !e.name.startsWith(".") && !SKIP_DIRS.has(e.name));
    const withPkg: string[] = [];
    for (const c of candidates) {
      const inner = await cloudfs.cloudBrowse(p.id, c.path);
      if (inner.some((e) => e.name === "package.json" && !e.dir)) withPkg.push(c.name);
    }
    return withPkg.length === 1 ? withPkg[0] : "";
  }
  const hasPkg = (d: string) => fs.existsSync(/*turbopackIgnore: true*/ path.join(d, "package.json"));
  if (hasPkg(p.dir)) return "";
  let candidates: string[] = [];
  try {
    candidates = fs
      .readdirSync(/*turbopackIgnore: true*/ p.dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith(".") && !SKIP_DIRS.has(d.name))
      .map((d) => d.name)
      .filter((n) => hasPkg(path.join(p.dir, n)));
  } catch {
    return "";
  }
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    // Prefer the folder with the most source files (the real app).
    const scored = await Promise.all(
      candidates.map(async (n) => ({ n, files: (await walk({ ...p, dir: path.join(p.dir, n) }, "", { maxFiles: 400 })).length })),
    );
    scored.sort((a, b) => b.files - a.files);
    if (scored[0] && scored[0].files > 0) return scored[0].n;
  }
  return "";
}

export async function listDir(p: Project, rel = ""): Promise<Entry[]> {
  if (p.bridge) {
    const r = await runOnBridge<{ entries: { name: string; path: string; type: string; size: number; mtime: number }[] }>(p.bridge, "fs.browse", { path: machinePath(p, rel) });
    return r.entries
      .filter((e) => e.name !== ".git")
      .map((e) => ({ name: e.name, path: relOfMachine(p, e.path), dir: e.type === "dir", size: e.size, mtime: e.mtime }))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
  }
  if (p.kind === "cloud") {
    const out = await cloudfs.cloudBrowse(p.id, rel);
    return out.filter((e) => e.name !== ".git").map((e) => ({ name: e.name, path: e.path, dir: e.dir, size: e.size, mtime: e.mtime }));
  }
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

export async function walk(p: Project, rel = "", opts: { maxFiles?: number; maxDepth?: number; skip?: boolean } = {}): Promise<string[]> {
  const max = opts.maxFiles ?? 5000;
  if (p.bridge) {
    const r = await runOnBridge<{ files: string[] }>(p.bridge, "fs.walk", { root: p.dir, sub: rel, maxFiles: max, maxDepth: opts.maxDepth ?? 12 });
    return r.files;
  }
  if (p.kind === "cloud") {
    return cloudfs.cloudWalk(p.id, rel, max);
  }
  const out: string[] = [];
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

export async function readText(p: Project, rel: string, maxBytes = 2_000_000) {
  if (p.bridge) {
    const r = await runOnBridge<{ content: string; size: number; truncated: boolean; binary: boolean; mtime?: number }>(p.bridge, "fs.readText", { path: machinePath(p, rel), maxBytes });
    return { content: r.binary ? "" : r.content, binary: r.binary, size: r.size, truncated: r.truncated, mtime: r.mtime || 0 };
  }
  if (p.kind === "cloud") {
    const r = await cloudfs.cloudRead(p.id, rel);
    if (!r) throw new Error(`File not found: ${rel}`);
    const binary = isBinary(r.data);
    return {
      content: binary ? "" : r.data.subarray(0, maxBytes).toString("utf8"),
      binary,
      size: r.size,
      truncated: r.data.length > maxBytes,
      mtime: r.mtime,
    };
  }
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

export async function writeText(p: Project, rel: string, content: string | Buffer) {
  if (p.bridge) {
    const text = Buffer.isBuffer(content) ? content.toString("utf8") : content;
    await runOnBridge(p.bridge, "fs.writeText", { path: machinePath(p, rel), content: text });
    return machinePath(p, rel);
  }
  if (p.kind === "cloud") {
    await cloudfs.cloudWrite(p.id, rel, content);
    return rel;
  }
  const abs = resolveIn(p, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return abs;
}
export async function exists(p: Project, rel: string): Promise<boolean> {
  if (p.bridge) {
    try {
      const r = await runOnBridge<{ exists: boolean }>(p.bridge, "fs.stat", { path: machinePath(p, rel) });
      return !!r.exists;
    } catch {
      return false;
    }
  }
  if (p.kind === "cloud") return cloudfs.cloudExists(p.id, rel);
  try {
    return fs.existsSync(/*turbopackIgnore: true*/ resolveIn(p, rel));
  } catch {
    return false;
  }
}
export async function removePath(p: Project, rel: string) {
  if (p.bridge) {
    await runOnBridge(p.bridge, "fs.delete", { path: machinePath(p, rel), recursive: true });
    return;
  }
  if (p.kind === "cloud") {
    await cloudfs.cloudDeleteFolder(p.id, rel);
    return;
  }
  const abs = resolveIn(p, rel);
  if (abs === p.dir) throw new Error("Cannot delete the project root");
  fs.rmSync(abs, { recursive: true, force: true });
}
export async function movePath(p: Project, from: string, to: string) {
  if (p.bridge) {
    await runOnBridge(p.bridge, "fs.move", { from: machinePath(p, from), to: machinePath(p, to) });
    return;
  }
  if (p.kind === "cloud") {
    const r = await cloudfs.cloudRead(p.id, from);
    if (!r) throw new Error(`File not found: ${from}`);
    await cloudfs.cloudWrite(p.id, to, r.data);
    await cloudfs.cloudDelete(p.id, from);
    return;
  }
  const a = resolveIn(p, from);
  const b = resolveIn(p, to);
  fs.mkdirSync(path.dirname(b), { recursive: true });
  fs.renameSync(a, b);
}

export async function grep(p: Project, pattern: string, sub = "", include = "", max = 200): Promise<string[]> {
  let re: RegExp;
  try {
    re = new RegExp(pattern, "i");
  } catch {
    re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
  const inc = include ? new RegExp("^" + include.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$") : null;
  if (p.bridge) {
    const r = await runOnBridge<{ matches: { file: string; line: number; text: string }[] }>(p.bridge, "fs.grep", { root: p.dir, sub, pattern, include, max });
    return r.matches.slice(0, max).map((m) => `${m.file}:${m.line}: ${String(m.text).trim().slice(0, 200)}`);
  }
  if (p.kind === "cloud") {
    const files = await cloudfs.cloudWalk(p.id, sub, 3000);
    const out: string[] = [];
    for (const f of files) {
      if (inc && !inc.test(path.posix.basename(f))) continue;
      const r = await cloudfs.cloudRead(p.id, f);
      if (!r || r.size > 1_500_000) continue;
      const buf = r.data;
      if (isBinary(buf)) continue;
      const ls = buf.toString("utf8").split("\n");
      for (let i = 0; i < ls.length; i++) {
        if (re.test(ls[i])) {
          out.push(`${f}:${i + 1}: ${ls[i].trim().slice(0, 200)}`);
          if (out.length >= max) return out;
        }
      }
    }
    return out;
  }
  const out: string[] = [];
  for (const f of await walk(p, sub, { maxFiles: 3000 })) {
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
export async function createArchive(p: Project, paths: string[], name: string) {
  const base = slugify(name.replace(/\.zip$/i, "")) || "archive";
  const rel = `exports/${base}.zip`;
  if (p.bridge) {
    // The archive is built on the machine and stays there.
    const target = machinePath(p, rel);
    const list = (paths.length ? paths : ["."]).map((r) => `"${machinePath(p, r.trim())}"`).join(" ");
    const r = await runOnBridge<{ code: number; stdout: string; stderr: string }>(p.bridge, "shell.exec", {
      cmd: `mkdir -p "$(dirname ${target})" && (cd "${p.dir}" && tar -a -cf "${target}" ${list})`,
      cwd: p.dir,
      timeoutMs: 60000,
    });
    if (r.code !== 0) throw new Error(r.stderr || "The archive could not be created.");
    const st = await runOnBridge<{ exists: boolean; size: number }>(p.bridge, "fs.stat", { path: target });
    return { rel, size: st.size || 0, entries: 0 };
  }
  if (p.kind === "cloud") {
    const dir = path.join(os.tmpdir(), `lumivane-${p.id}`);
    fs.mkdirSync(path.join(dir, "exports"), { recursive: true });
    await cloudSyncIn(p, dir);
    const zip = new AdmZip();
    const addRel = (relPath: string) => {
      const abs = path.join(dir, relPath);
      if (!fs.existsSync(abs)) return;
      if (fs.statSync(abs).isDirectory()) {
        const all = fs.readdirSync(abs, { recursive: true, withFileTypes: true }) as unknown as fs.Dirent[];
        for (const f of all) if (f.isFile()) {
          const parent = (f as unknown as { parentPath?: string; path?: string }).parentPath || (f as unknown as { path?: string }).path || dir;
          const relFile = path.relative(dir, path.join(parent, f.name)).split(path.sep).join("/");
          zip.addLocalFile(path.join(parent, f.name), path.dirname(relFile) === "." ? "" : path.dirname(relFile));
        }
      } else zip.addLocalFile(abs, path.dirname(relPath) === "." ? "" : path.dirname(relPath));
    };
    for (const r of paths.length ? paths : ["."]) addRel(r.trim());
    const buf = zip.toBuffer();
    await cloudfs.cloudWrite(p.id, rel, buf);
    await cloudSyncOut(p, dir);
    return { rel, size: buf.length, entries: zip.getEntries().length };
  }
  const zip = new AdmZip();
  const addRel = async (relPath: string) => {
    const abs = resolveIn(p, relPath);
    if (!fs.existsSync(/*turbopackIgnore: true*/ abs)) return;
    if (fs.statSync(/*turbopackIgnore: true*/ abs).isDirectory()) {
      for (const f of await walk(p, relPath, { maxFiles: 8000 })) zip.addLocalFile(resolveIn(p, f), path.dirname(f) === "." ? "" : path.dirname(f));
    } else zip.addLocalFile(abs, path.dirname(relPath) === "." ? "" : path.dirname(relPath));
  };
  for (const r of paths.length ? paths : ["."]) await addRel(r.trim());
  await writeText(p, rel, zip.toBuffer());
  return { rel, size: fs.statSync(/*turbopackIgnore: true*/ resolveIn(p, rel)).size, entries: zip.getEntries().length };
}

export async function zipBuffer(p: Project, rel = ""): Promise<Buffer> {
  if (p.bridge) {
    const zip = new AdmZip();
    const files = await walk(p, rel, { maxFiles: 20000 });
    for (const f of files) {
      const r = await runOnBridge<{ content: string; binary: boolean }>(p.bridge, "fs.readText", { path: machinePath(p, f), maxBytes: 5_000_000 });
      zip.addFile(f, Buffer.from(r.content, "utf8"));
    }
    return zip.toBuffer();
  }
  if (p.kind === "cloud") {
    const zip = new AdmZip();
    const files = await cloudfs.cloudWalk(p.id, rel, 20000);
    for (const f of files) {
      const r = await cloudfs.cloudRead(p.id, f);
      if (r) zip.addFile(f, r.data);
    }
    return zip.toBuffer();
  }
  const zip = new AdmZip();
  const abs = resolveIn(p, rel);
  if (fs.statSync(/*turbopackIgnore: true*/ abs).isFile()) zip.addLocalFile(abs);
  else for (const f of await walk(p, rel, { maxFiles: 20000 })) zip.addLocalFile(resolveIn(p, f), path.dirname(f) === "." ? "" : path.dirname(f));
  return zip.toBuffer();
}

export async function extractArchive(p: Project, rel: string, destRel: string): Promise<string[]> {
  if (p.bridge) {
    const src = machinePath(p, rel);
    const dest = machinePath(p, destRel);
    const r = await runOnBridge<{ code: number; stdout: string; stderr: string }>(p.bridge, "shell.exec", {
      cmd: `mkdir -p "${dest}" && (cd "${dest}" && tar -xf "${src}")`,
      cwd: p.dir,
      timeoutMs: 120000,
    });
    if (r.code !== 0) throw new Error(r.stderr || "The archive could not be extracted.");
    return await walk(p, destRel, { maxFiles: 2000, skip: false });
  }
  if (p.kind === "cloud") {
    const dir = path.join(os.tmpdir(), `lumivane-${p.id}`);
    fs.mkdirSync(dir, { recursive: true });
    await cloudSyncIn(p, dir);
    const abs = path.join(dir, rel);
    const dest = path.join(dir, destRel);
    fs.mkdirSync(dest, { recursive: true });
    if (/\.zip$/i.test(abs)) {
      const zip = new AdmZip(abs);
      for (const e of zip.getEntries()) {
        const target = path.resolve(dest, e.entryName);
        if (!target.startsWith(dest + path.sep) && target !== dest) continue; // zip-slip guard
        if (e.isDirectory) fs.mkdirSync(target, { recursive: true });
        else {
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, e.getData());
        }
      }
    } else {
      await new Promise<void>((res, rej) => {
        const c = spawn("tar", ["-xf", abs, "-C", dest]);
        c.on("exit", (code) => (code === 0 ? res() : rej(new Error("tar exited " + code))));
        c.on("error", rej);
      });
    }
    await cloudSyncOut(p, dir);
    return await walk(p, destRel, { maxFiles: 2000, skip: false });
  }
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
    out.push(...(await walk(p, destRel, { maxFiles: 2000, skip: false })));
  } else throw new Error("Unsupported archive type (zip, tar, tgz supported)");
  return out;
}

/* ───────────── Publish ───────────── */
export async function publishDir(p: Project, rel: string, slug: string) {
  if (p.bridge) {
    const src = machinePath(p, rel || ".");
    const dest = machinePath(p, `published/${slug}`);
    const r = await runOnBridge<{ code: number; stdout: string; stderr: string }>(p.bridge, "shell.exec", {
      cmd: `rm -rf "${dest}" && mkdir -p "${dest}" && cp -r "${src}/." "${dest}/"`,
      cwd: p.dir,
      timeoutMs: 60000,
    });
    if (r.code !== 0) throw new Error(r.stderr || "The folder could not be published.");
    await store.put("published", slug, { id: slug, slug, dir: machinePath(p, "published"), bridge: p.bridge, machine: p.machine, at: Date.now() });
    return `/p/${slug}/`;
  }
  if (p.kind === "cloud") {
    const base = String(rel || "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
    const files = await cloudfs.cloudWalk(p.id, base, 5000);
    const index = base ? `${base}/index.html` : "index.html";
    if (!files.some((f) => f === index)) throw new Error(`No index.html in '${rel || "."}'. Build a static site first (e.g. Next.js output:'export' → out/).`);
    for (const f of files) {
      const r = await cloudfs.cloudRead(p.id, f);
      if (!r) continue;
      const rel2 = base && f.startsWith(base + "/") ? f.slice(base.length + 1) : path.posix.basename(f);
      await cloudfs.cloudWrite(p.id, `published/${slug}/${rel2}`, r.data);
    }
    await store.put("published", slug, { id: slug, slug, projectId: p.id, at: Date.now() });
    return `/p/${slug}/`;
  }
  const src = resolveIn(p, rel || ".");
  if (!fs.existsSync(/*turbopackIgnore: true*/ path.join(src, "index.html"))) throw new Error(`No index.html in '${rel || "."}'. Build a static site first (e.g. Next.js output:'export' → out/).`);
  const dest = path.join(PUBLISH_DIR, slug);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true, filter: (s) => !/node_modules|\.git(\/|$)/.test(s) });
  await store.put("published", slug, { id: slug, slug, dir: dest, at: Date.now() });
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
export async function listArtifacts(p: Project, limit = 300): Promise<Artifact[]> {
  if (p.bridge) {
    try {
      const r = await runOnBridge<{ artifacts: Artifact[] }>(p.bridge, "fs.artifacts", { path: p.dir, limit });
      return r.artifacts;
    } catch {
      return [];
    }
  }
  if (p.kind === "cloud") {
    const files = await cloudfs.cloudList(p.id, "");
    const out: Artifact[] = [];
    for (const f of files) {
      if (f.size > 5_000_000) continue;
      const ext = (f.path.split(".").pop() || "").toLowerCase();
      const kind: Artifact["kind"] = CODE_EXT.has(ext) ? "code" : DOC_EXT.has(ext) ? "doc" : IMG_EXT.has(ext) ? "image" : VID_EXT.has(ext) ? "video" : DATA_EXT.has(ext) ? "data" : "other";
      if (kind === "other" && ext !== "lock" && !f.path.split("/").pop()!.startsWith(".")) continue;
      let lines: number | undefined;
      if (kind === "code" || kind === "doc") {
        const r = await cloudfs.cloudRead(p.id, f.path);
        if (r && r.size <= 400_000) lines = r.data.toString("utf8").split("\n").length;
      }
      out.push({ path: f.path, size: f.size, mtime: f.mtime, ext, kind, lines });
    }
    return out.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
  }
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

export async function runCommand(
  p: Project,
  cmd: string,
  o: { cwd?: string; timeoutSec?: number; background?: boolean; signal?: AbortSignal; onData?: (s: string) => void; bgWaitMs?: number } = {},
): Promise<CmdResult> {
  // ── On a connected machine the command runs there ──
  if (p.bridge) {
    const cwd = machinePath(p, o.cwd || "");
    try {
      const r = await runOnBridge<{ code: number; stdout: string; stderr: string }>(
        p.bridge,
        "shell.exec",
        { cmd, cwd, timeoutMs: Math.max(10, o.timeoutSec ?? 300) * 1000 },
        Math.max(30_000, (o.timeoutSec ?? 300) * 1000),
      );
      const out = `${r.stdout || ""}${r.stderr ? (r.stdout ? "\r\n" : "") + r.stderr : ""}`;
      termWrite(p.id, out.replace(/\r?\n/g, "\r\n"));
      o.onData?.(out);
      return { output: out, code: r.code, pid: 0, background: !!o.background, ports: [], timedOut: false };
    } catch (e) {
      const msg = errMsg(e);
      termWrite(p.id, `\x1b[31m${msg}\x1b[0m\r\n`);
      return { output: msg, code: -1, pid: 0, background: !!o.background, ports: [], timedOut: false };
    }
  }
  // ── In the cloud the files are synced into the container, the command runs there ──
  if (p.kind === "cloud") return cloudRunCommand(p, cmd, o);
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
    const bg = o.background ? setTimeout(() => finish({ stillRunning: true, code: null }), o.bgWaitMs ?? 7000) : (undefined as unknown as ReturnType<typeof setTimeout>);
  });
}

/* ───────────── the cloud workspace ───────────── */
/** Copy the files of a cloud project into the container. */
async function cloudSyncIn(p: Project, dir: string): Promise<number> {
  const files = await cloudfs.cloudList(p.id, "");
  let count = 0;
  for (const f of files) {
    if (count > 300) break;
    if (f.size > 3_000_000) continue;
    const r = await cloudfs.cloudRead(p.id, f.path);
    if (!r) continue;
    const target = path.join(dir, f.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, r.data);
    count++;
  }
  return count;
}

/** Copy the files of the container back into the media store. */
async function cloudSyncOut(p: Project, dir: string): Promise<void> {
  const manifest = (await store.get<{ files: Record<string, { size: number; hash: string }> }>("ws_manifest", p.id))?.files || {};
  const next: Record<string, { size: number; hash: string }> = {};
  const rec = (d: string, rel = "") => {
    let ents: fs.Dirent[] = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (SKIP_DIRS.has(e.name) || e.name === ".git") continue;
      const full = path.join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) rec(full, r);
      else if (e.isFile()) {
        try {
          const buf = fs.readFileSync(full);
          const hash = crypto.createHash("sha1").update(buf).digest("hex");
          next[r] = { size: buf.length, hash };
          const old = manifest[r];
          if (!old || old.hash !== hash) void cloudfs.cloudWrite(p.id, r, buf);
        } catch {
          /* ignore */
        }
      }
    }
  };
  rec(dir);
  for (const gone of Object.keys(manifest)) if (!next[gone]) void cloudfs.cloudDelete(p.id, gone);
  await store.put("ws_manifest", p.id, { files: next });
}

/**
 * The environment of a command in the cloud container.
 *
 * The container of a serverless platform has no usable home directory (its
 * path does not exist), so npm and other tools fail with "ENOENT: mkdir
 * '/home/…'" when they write their cache. Everything is therefore pointed at
 * the writable folder of the project.
 */
function cloudEnv(dir: string): NodeJS.ProcessEnv {
  const env = shellEnv();
  const home = path.join(dir, ".home");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(home, ".npm"), { recursive: true });
  Object.assign(env, {
    HOME: home,
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    npm_config_cache: path.join(home, ".npm"),
    npm_config_prefix: path.join(home, ".npm-global"),
    npm_config_userconfig: path.join(home, ".npmrc"),
    npm_config_update_notifier: "false",
    npm_config_fund: "false",
    npm_config_audit: "false",
    TMPDIR: path.join(dir, ".tmp"),
  });
  fs.mkdirSync(env.TMPDIR as string, { recursive: true });
  return env;
}

/**
 * Run a command in the cloud: the project is copied into the container, the
 * command runs there and the result goes back into the media store.
 */
async function cloudRunCommand(
  p: Project,
  cmd: string,
  o: { cwd?: string; timeoutSec?: number; background?: boolean; signal?: AbortSignal; onData?: (s: string) => void; bgWaitMs?: number } = {},
): Promise<CmdResult> {
  termWrite(p.id, `\x1b[36m$ ${cmd}\x1b[0m\r\n`);
  const dir = path.join(os.tmpdir(), `lumivane-${p.id}`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    await cloudSyncIn(p, dir);
    const cwd = o.cwd ? path.join(dir, o.cwd) : dir;
    fs.mkdirSync(cwd, { recursive: true });
    const sh = shellFor();
    const child = spawn(/*turbopackIgnore: true*/ sh.file, [...sh.args, cmd], { cwd, shell: false, env: cloudEnv(dir), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let out = "";
    const OUT_CAP = 300_000;
    const onChunk = (b: Buffer) => {
      const s = b.toString("utf8");
      out += s;
      if (out.length > OUT_CAP) out = out.slice(-OUT_CAP);
      termWrite(p.id, s.replace(/\r?\n/g, "\r\n"));
      o.onData?.(s);
    };
    child.stdout?.on("data", onChunk);
    child.stderr?.on("data", onChunk);
    const result = await new Promise<CmdResult>((resolve) => {
      let done = false;
      const finish = (r: Partial<CmdResult>) => {
        if (done) return;
        done = true;
        clearTimeout(tm);
        resolve({ output: out, code: null, pid: child.pid || 0, background: false, ports: [], ...r });
      };
      child.on("error", (e) => {
        out += e.message;
        finish({ code: -1 });
      });
      child.on("exit", (code) => finish({ code }));
      const tm = setTimeout(() => {
        try {
          child.kill();
        } catch {
          /* gone */
        }
        finish({ code: null, timedOut: true });
      }, Math.min(Math.max(15, o.timeoutSec ?? 240), 280) * 1000);
    });
    await cloudSyncOut(p, dir);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* the container will clean it up */
    }
    return result;
  } catch (e) {
    const msg = errMsg(e);
    termWrite(p.id, `\x1b[31m${msg}\x1b[0m\r\n`);
    return { output: msg, code: -1, pid: 0, background: false, ports: [] };
  }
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

export async function dirSize(p: Project): Promise<{ files: number; bytes: number }> {
  if (p.bridge) {
    try {
      const r = await runOnBridge<{ files: number; bytes: number }>(p.bridge, "fs.size", { path: p.dir });
      return r;
    } catch {
      return { files: 0, bytes: 0 };
    }
  }
  if (p.kind === "cloud") {
    const files = await cloudfs.cloudList(p.id, "");
    return { files: files.length, bytes: files.reduce((a, f) => a + f.size, 0) };
  }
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
