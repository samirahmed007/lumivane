import crypto from "node:crypto";
import * as store from "./store";
import { blobDownload, blobList, blobRemove, blobUpload } from "./blob";

/* ──────────────────────────────────────────────────────────────
   The cloud workspace.

   A serverless deployment has no file system of its own, so the workspace of
   a chat lives in the blob store and the commands run inside the container.

     project ──► blob (encrypted files)      the file tree of the agent
     command  ──► /tmp (synced copy)         the commands of the agent

   The files are encrypted: a public deployment must never show the code of a
   user to anyone who knows a file name. The key lives in the database of the
   instance, so only this instance can read them.
   ────────────────────────────────────────────────────────────── */

/** The prefix every workspace file gets inside the blob store. */
export const WS_PREFIX = "ws";

let blobMod: typeof import("@vercel/blob") | null = null;
async function blobs() {
  if (!blobMod) blobMod = await import("@vercel/blob");
  return blobMod;
}

function token(): string | undefined {
  return process.env.MEDIA_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN || undefined;
}
let keyCache: Buffer | null = null;
async function instanceKey(): Promise<Buffer> {
  if (keyCache) return keyCache;
  if (process.env.LUMIVANE_DATA_SECRET) {
    keyCache = crypto.createHash("sha256").update(process.env.LUMIVANE_DATA_SECRET).digest();
    return keyCache;
  }
  const rec = await store.get<{ value: string }>("instance", "data-secret");
  const value = rec?.value || crypto.randomBytes(32).toString("hex");
  if (!rec) await store.put("instance", "data-secret", { value });
  keyCache = crypto.createHash("sha256").update(value).digest();
  return keyCache;
}

function encrypt(key: Buffer, data: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

function decrypt(key: Buffer, data: Buffer): Buffer {
  const iv = data.subarray(0, 12);
  const tag = data.subarray(12, 28);
  const body = data.subarray(28);
  const d = crypto.createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]);
}

/* ───────────── paths ───────────── */
export function wsPath(projectId: string, rel = ""): string {
  const clean = String(rel || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((s) => s && s !== "." && s !== "..")
    .join("/");
  return clean ? `${WS_PREFIX}/${projectId}/${clean}` : `${WS_PREFIX}/${projectId}/`;
}

/* ───────────── files ───────────── */
export interface CloudFile {
  path: string;
  size: number;
  mtime: number;
}

/**
 * The fallback store.
 *
 * The blob store of a deployment can be unavailable (a suspended store, a
 * missing token). The files of the workspace then go into the database of the
 * instance, so the agent, the skills and the workspace keep working. The
 * content stays encrypted — only the key is passed on.
 */
const DB_COLLECTION = "ws_files";
interface DbFile {
  projectId: string;
  path: string;
  data: string; // base64 of the encrypted content
  size: number;
  mtime: number;
}
const dbKey = (projectId: string, rel: string) => `${projectId}/${rel}`;

async function dbWrite(projectId: string, rel: string, buf: Buffer): Promise<void> {
  await store.put<DbFile>(DB_COLLECTION, dbKey(projectId, rel), {
    projectId,
    path: rel,
    data: buf.toString("base64"),
    size: buf.length,
    mtime: Date.now(),
  });
}
async function dbRead(projectId: string, rel: string): Promise<DbFile | null> {
  return store.get<DbFile>(DB_COLLECTION, dbKey(projectId, rel));
}
async function dbList(projectId: string): Promise<DbFile[]> {
  const all = await store.list<DbFile>(DB_COLLECTION);
  // Only the files of this project.
  return all.filter((f) => f?.projectId === projectId && f?.path !== undefined && typeof f.data === "string");
}
async function dbDelete(projectId: string, rel: string): Promise<void> {
  await store.del(DB_COLLECTION, dbKey(projectId, rel));
}

/**
 * The relative path of a file inside the project.
 *
 * The path can come from the user or from a model: "./src/app.ts" and "src"
 * mean the same file, "." is the root of the project.
 */
export function normRel(rel: string | undefined | null): string {
  let s = String(rel == null ? "" : rel).split(String.fromCharCode(92)).join("/").trim();
  while (s.startsWith("./")) s = s.slice(2);
  while (s.startsWith("/")) s = s.slice(1);
  if (s === ".") return "";
  return s;
}

/**
 * Is the problem of the blob store one that the fallback can solve?
 *
 * In the cloud the blob store is the first choice, the database is the
 * fallback. Every problem of the store is therefore answered by the database.
 */
function storeDown(e: unknown): boolean {
  const m = String((e as Error)?.message || e || "");
  if (!m) return false;
  if (/vercel blob|blob store|storage/i.test(m)) return true;
  return /suspend|not found|does not exist|forbidden|unauthoriz|invalid|bad request|(400|401|402|403|404|408|429|500|502|503)|ENOENT|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed/i.test(m);
}

export async function cloudList(projectId: string, rel = ""): Promise<CloudFile[]> {
  rel = normRel(rel);
  const prefix = wsPath(projectId, rel);
  const out: CloudFile[] = [];
  const seen = new Set<string>();
  try {
    for (const b of await blobList(prefix)) {
      const p = b.pathname.slice(`${WS_PREFIX}/${projectId}/`.length);
      if (!p) continue;
      seen.add(p);
      out.push({ path: p, size: b.size, mtime: new Date(b.uploadedAt).getTime() });
    }
  } catch (e) {
    if (!storeDown(e)) throw e;
  }
  // The files of the fallback store are added.
  for (const f of await dbList(projectId)) {
    if (!f.path) continue;
    if (rel && f.path !== rel && !f.path.startsWith(`${rel}/`)) continue;
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    out.push({ path: f.path, size: f.size, mtime: f.mtime });
  }
  return out;
}

/** The entries of one folder (files and folders, one level). */
export async function cloudBrowse(projectId: string, rel = ""): Promise<{ name: string; path: string; dir: boolean; size: number; mtime: number }[]> {
  const files = await cloudList(projectId, rel);
  const base = normRel(rel);
  const seen = new Map<string, { name: string; path: string; dir: boolean; size: number; mtime: number }>();
  for (const f of files) {
    const rest = base && f.path.startsWith(base + "/") ? f.path.slice(base.length + 1) : f.path;
    const slash = rest.indexOf("/");
    if (slash === -1) {
      seen.set(rest, { name: rest, path: f.path, dir: false, size: f.size, mtime: f.mtime });
    } else {
      const dirName = rest.slice(0, slash);
      const key = dirName + "/";
      const prev = seen.get(key);
      if (!prev || f.mtime > prev.mtime) seen.set(key, { name: dirName, path: base ? `${base}/${dirName}` : dirName, dir: true, size: 0, mtime: f.mtime });
    }
  }
  return [...seen.values()].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

export async function cloudRead(projectId: string, rel: string): Promise<{ data: Buffer; size: number; mtime: number } | null> {
  rel = normRel(rel);
  const key = await instanceKey();
  const pathname = wsPath(projectId, rel);
  try {
    const res = await blobDownload(pathname);
    if (res) {
      const buf = decrypt(key, res.data);
      return { data: buf, size: buf.length, mtime: new Date(res.uploadedAt || Date.now()).getTime() };
    }
  } catch (e) {
    if (!storeDown(e)) return null;
  }
  // The file may live in the fallback store.
  const rec = await dbRead(projectId, rel);
  if (!rec?.data) return null;
  try {
    const buf = decrypt(key, Buffer.from(rec.data, "base64"));
    return { data: buf, size: buf.length, mtime: rec.mtime };
  } catch {
    return null;
  }
}

export async function cloudWrite(projectId: string, rel: string, content: Buffer | string): Promise<{ size: number }> {
  rel = normRel(rel);
  const key = await instanceKey();
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  const enc = encrypt(key, buf);
  try {
    await blobUpload(wsPath(projectId, rel), enc, { contentType: "application/octet-stream" });
  } catch (e) {
    if (!storeDown(e)) throw e;
    // The blob store is not available — the file goes into the database.
    await dbWrite(projectId, rel, enc);
  }
  return { size: buf.length };
}

export async function cloudDelete(projectId: string, rel: string): Promise<void> {
  rel = normRel(rel);
  try {
    await blobRemove(wsPath(projectId, rel));
  } catch {
    /* already gone */
  }
  await dbDelete(projectId, rel).catch(() => undefined);
}

/** Delete a folder and everything in it. */
export async function cloudDeleteFolder(projectId: string, rel: string): Promise<void> {
  rel = normRel(rel);
  const files = await cloudList(projectId, rel);
  for (const f of files) {
    try {
      await blobRemove(`${WS_PREFIX}/${projectId}/${f.path}`);
    } catch {
      /* ignore */
    }
    await dbDelete(projectId, f.path).catch(() => undefined);
  }
}

export async function cloudExists(projectId: string, rel: string): Promise<boolean> {
  rel = normRel(rel);
  const pathname = wsPath(projectId, rel);
  const files = await cloudList(projectId, rel);
  const name = pathname.slice(`${WS_PREFIX}/${projectId}/`.length);
  if (files.some((f) => f.path === name)) return true;
  if (!rel) return files.length > 0;
  // A folder exists when something is inside of it.
  return files.some((f) => f.path.startsWith(`${name}/`));
}

/** All file paths of the project. */
export async function cloudWalk(projectId: string, rel = "", maxFiles = 5000): Promise<string[]> {
  const files = await cloudList(projectId, rel);
  return files.slice(0, maxFiles).map((f) => f.path);
}
