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

export async function cloudList(projectId: string, rel = ""): Promise<CloudFile[]> {
  const prefix = wsPath(projectId, rel);
  const out: CloudFile[] = [];
  for (const b of await blobList(prefix)) {
    const p = b.pathname.slice(`${WS_PREFIX}/${projectId}/`.length);
    if (!p) continue;
    out.push({ path: p, size: b.size, mtime: new Date(b.uploadedAt).getTime() });
  }
  return out;
}

/** The entries of one folder (files and folders, one level). */
export async function cloudBrowse(projectId: string, rel = ""): Promise<{ name: string; path: string; dir: boolean; size: number; mtime: number }[]> {
  const files = await cloudList(projectId, rel);
  const base = String(rel || "").replace(/\\/g, "/").replace(/^\/+/, "");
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
  const key = await instanceKey();
  const pathname = wsPath(projectId, rel);
  try {
    const res = await blobDownload(pathname);
    if (!res) return null;
    const buf = decrypt(key, res.data);
    return { data: buf, size: buf.length, mtime: new Date(res.uploadedAt || Date.now()).getTime() };
  } catch {
    return null;
  }
}

export async function cloudWrite(projectId: string, rel: string, content: Buffer | string): Promise<{ size: number }> {
  const key = await instanceKey();
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  await blobUpload(wsPath(projectId, rel), encrypt(key, buf), { contentType: "application/octet-stream" });
  return { size: buf.length };
}

export async function cloudDelete(projectId: string, rel: string): Promise<void> {
  try {
    await blobRemove(wsPath(projectId, rel));
  } catch {
    /* already gone */
  }
}

/** Delete a folder and everything in it. */
export async function cloudDeleteFolder(projectId: string, rel: string): Promise<void> {
  const files = await cloudList(projectId, rel);
  for (const f of files) {
    try {
      await blobRemove(`${WS_PREFIX}/${projectId}/${f.path}`);
    } catch {
      /* ignore */
    }
  }
}

export async function cloudExists(projectId: string, rel: string): Promise<boolean> {
  const pathname = wsPath(projectId, rel);
  const files = await cloudList(projectId, rel);
  if (files.some((f) => f.path === pathname.slice(`${WS_PREFIX}/${projectId}/`.length))) return true;
  if (!rel) return files.length > 0;
  const prefix = pathname.slice(`${WS_PREFIX}/${projectId}/`.length);
  return files.some((f) => f.path.startsWith(prefix));
}

/** All file paths of the project. */
export async function cloudWalk(projectId: string, rel = "", maxFiles = 5000): Promise<string[]> {
  const files = await cloudList(projectId, rel);
  return files.slice(0, maxFiles).map((f) => f.path);
}
