import fs from "node:fs";
import path from "node:path";
import { MEDIA_DIR, ensureDirs, mimeOf, serveFile } from "./paths";
import { log, errMsg } from "./logbuf";

/**
 * Media storage.
 *
 * Lumivane keeps every generated asset (image, clip) in one place. Where that
 * place is depends on where the app runs:
 *
 *   • "fs"   — the file lives in the data folder on disk. Used by the desktop
 *              app and by self-hosted installations.
 *   • "blob" — the file lives in Vercel Blob. Used by the cloud deployment,
 *              where the file system of a serverless function is ephemeral.
 *
 * The driver is chosen automatically: a Blob token in the environment means
 * "blob", otherwise "fs". LUMIVANE_MEDIA_STORE ("fs" | "blob") overrides it,
 * which is handy for testing.
 */

export type MediaDriver = "fs" | "blob";

/** The read-write token of the media store (Vercel Blob). */
export function mediaToken(): string | undefined {
  return process.env.MEDIA_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN || undefined;
}

export function mediaDriver(): MediaDriver {
  const forced = (process.env.LUMIVANE_MEDIA_STORE || "").toLowerCase();
  if (forced === "fs" || forced === "file" || forced === "local") return "fs";
  if (forced === "blob" || forced === "vercel") return "blob";
  return mediaToken() ? "blob" : "fs";
}

/** True when the app runs on a platform without a persistent file system. */
export function isServerless(): boolean {
  return !!process.env.VERCEL || !!process.env.AWS_LAMBDA_FUNCTION_NAME || !!process.env.FUNCTION_TARGET;
}

/** Absolute path of a media file on disk (only used by the "fs" driver). */
export function mediaFilePath(file: string) {
  return path.join(MEDIA_DIR, path.basename(file));
}

export interface StoredMedia {
  /** The file name of the asset (what is stored in the media record). */
  file: string;
  /** A permanent public URL (Blob driver) — the app still serves /api/media/file/<id>. */
  url?: string;
  /** Size in bytes. */
  size: number;
}

/* ───────────── Vercel Blob driver ───────────── */
let blobMod: typeof import("@vercel/blob") | null = null;
async function blobs() {
  if (!blobMod) blobMod = await import("@vercel/blob");
  return blobMod;
}

/**
 * A blob store can be public or private. Newer stores are private, and a
 * public upload into a private store fails. The mode is detected once and
 * then remembered for the whole process.
 */
let blobAccess: "public" | "private" | null = null;
export function blobAccessMode(): "public" | "private" | null {
  return blobAccess;
}
const privateStore = (e: unknown) => /private (access|store)/i.test(errMsg(e));

/**
 * The store can be suspended (a billing problem of the deployment). The reason
 * is kept so that every place that needs the store can explain it.
 */
let blobProblem = "";
export function blobProblemMessage(): string {
  return blobProblem;
}
function noteBlobProblem(e: unknown): void {
  const m = errMsg(e);
  if (/suspend/i.test(m)) blobProblem = "The media store of this deployment is suspended (Vercel Blob). The media and the files of the cloud workspace cannot be stored until the store is active again.";
  else if (/not found|does not exist|invalid/i.test(m) && /store/i.test(m)) blobProblem = `The media store of this deployment cannot be reached: ${m.slice(0, 120)}`;
}

/** The access modes to try (the detected one first). */
function accessModes(): ("public" | "private")[] {
  return blobAccess ? [blobAccess] : ["public", "private"];
}

/** Put a file into the store. */
export async function blobUpload(pathname: string, data: Buffer, opts: { contentType?: string; overwrite?: boolean } = {}): Promise<{ url?: string }> {
  const { put } = await blobs();
  const token = mediaToken();
  let last: unknown = null;
  for (const access of accessModes()) {
    try {
      const res = await put(pathname, data, {
        access,
        contentType: opts.contentType || "application/octet-stream",
        addRandomSuffix: false,
        allowOverwrite: opts.overwrite !== false,
        cacheControlMaxAge: 60 * 60 * 24 * 30,
        token,
      });
      blobAccess = access;
      return { url: res.url };
    } catch (e) {
      last = e;
      noteBlobProblem(e);
      if (access === "public" && privateStore(e)) continue; // the store is private — try again
      throw e;
    }
  }
  throw last;
}

/** Read a file from the store. */
export async function blobDownload(pathname: string): Promise<{ data: Buffer; contentType?: string; uploadedAt?: Date } | null> {
  const { get } = await blobs();
  const token = mediaToken();
  let last: unknown = null;
  for (const access of accessModes()) {
    try {
      const res = await get(pathname, { access, token });
      if (!res) return null;
      if (res.statusCode !== 200 || !res.stream) return null;
      blobAccess = access;
      const data = Buffer.from(await new Response(res.stream).arrayBuffer());
      return { data, contentType: res.blob.contentType, uploadedAt: res.blob.uploadedAt };
    } catch (e) {
      last = e;
      noteBlobProblem(e);
      if (access === "public" && privateStore(e)) continue;
      throw e;
    }
  }
  throw last;
}

/** Remove a file from the store. */
export async function blobRemove(pathname: string): Promise<void> {
  const { del } = await blobs();
  const token = mediaToken();
  await del(pathname, { token }).catch((e) => log("warn", "media", `Could not delete blob ${pathname}`, errMsg(e)));
}

/** List the files of a folder. */
export async function blobList(prefix: string): Promise<{ pathname: string; size: number; uploadedAt: Date }[]> {
  const { list } = await blobs();
  const token = mediaToken();
  const out: { pathname: string; size: number; uploadedAt: Date }[] = [];
  let cursor: string | undefined;
  do {
    const res = await list({ prefix, token, limit: 1000, cursor });
    for (const b of res.blobs) out.push({ pathname: b.pathname, size: b.size, uploadedAt: b.uploadedAt });
    cursor = res.hasMore ? res.cursor : undefined;
  } while (cursor);
  return out;
}

/** Pathname of an asset inside the blob store. */
function blobPath(file: string) {
  return `media/${path.basename(file)}`;
}

async function blobPut(name: string, buf: Buffer, mime: string): Promise<StoredMedia> {
  const res = await blobUpload(blobPath(name), buf, { contentType: mime });
  return { file: name, url: res.url, size: buf.length };
}

async function blobGet(file: string): Promise<{ buf: Buffer; mime: string } | null> {
  const res = await blobDownload(blobPath(file));
  if (!res) return null;
  return { buf: res.data, mime: res.contentType || mimeOf(file) };
}

async function blobDel(file: string): Promise<void> {
  await blobRemove(blobPath(file));
}

/* ───────────── Public API ───────────── */

/** Store an asset and return where it lives. */
export async function storeMedia(name: string, buf: Buffer, mime: string): Promise<StoredMedia> {
  if (mediaDriver() === "blob") {
    try {
      return await blobPut(name, buf, mime);
    } catch (e) {
      log("error", "media", `Blob upload failed for ${name}`, errMsg(e));
      throw new Error(`Could not store the file: ${errMsg(e).slice(0, 200)}`);
    }
  }
  ensureDirs();
  fs.writeFileSync(mediaFilePath(name), buf);
  return { file: name, size: buf.length };
}

/** Read an asset back (used by the zip export and the gateway). */
export async function readMedia(file: string): Promise<{ buf: Buffer; mime: string } | null> {
  if (mediaDriver() === "blob") {
    try {
      return await blobGet(file);
    } catch (e) {
      log("warn", "media", `Could not read blob ${file}`, errMsg(e));
      return null;
    }
  }
  try {
    const abs = mediaFilePath(file);
    if (!fs.existsSync(/*turbopackIgnore: true*/ abs)) return null;
    return { buf: fs.readFileSync(/*turbopackIgnore: true*/ abs), mime: mimeOf(file) };
  } catch {
    return null;
  }
}

/** Remove an asset. Missing files are not an error. */
export async function removeMedia(file: string): Promise<void> {
  if (mediaDriver() === "blob") return blobDel(file);
  try {
    fs.rmSync(mediaFilePath(file), { force: true });
  } catch {
    /* already gone */
  }
}

/** How a media file is delivered to the browser. */
export interface MediaSource {
  file?: string;
  url?: string;
  mime?: string;
  size?: number;
  /** The name the file gets when it is downloaded (defaults to the stored file name). */
  name?: string;
}

/**
 * A readable file name for a download: the prompt as words, plus the id so
 * two files never collide.
 */
export function mediaDownloadName(it: { id?: string; prompt?: string; file?: string }): string {
  const ext = (it.file || "").match(/\.[a-z0-9]+$/i)?.[0] || ".bin";
  const words = (it.prompt || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return `${words || "lumivane"}-${it.id || "asset"}${ext}`;
}

/**
 * Serve an asset.
 *
 * Small files are streamed through the app (same origin, works with the access
 * code). Big files (videos) are handed to the CDN with a redirect: a serverless
 * function cannot push more than a few megabytes through its response.
 */
export async function serveMedia(src: MediaSource, req: Request, download = false): Promise<Response> {
  if (!src.file && !src.url) return new Response("Not found", { status: 404 });
  const mime = src.mime || mimeOf(src.file || "");
  const name = src.name || path.basename(src.file || "media");
  if (mediaDriver() === "blob") {
    const size = src.size ?? 0;
    if (src.url && size > 4_000_000) {
      /* Big files go straight to the CDN. "?download=1" makes the browser save it. */
      const location = download ? `${src.url}${src.url.includes("?") ? "&" : "?"}download=1&filename=${encodeURIComponent(name)}` : src.url;
      const h = new Headers({ "content-type": mime, "cache-control": "public, max-age=300" });
      return new Response(null, { status: 302, headers: { location, ...Object.fromEntries(h.entries()) } });
    }
    const { get } = await blobs();
    const res = await get(blobPath(src.file || ""), { access: "public", token: mediaToken() });
    if (!res || res.statusCode !== 200 || !res.stream) return new Response("Not found", { status: 404 });
    const headers: Record<string, string> = { "content-type": res.blob.contentType || mime, "accept-ranges": "bytes", "cache-control": "public, max-age=300" };
    if (download) headers["content-disposition"] = `attachment; filename="${name}"`;
    const range = req.headers.get("range");
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = m?.[1] ? parseInt(m[1]) : 0;
      const end = m?.[2] ? Math.min(parseInt(m[2]), res.blob.size - 1) : res.blob.size - 1;
      if (start <= end && start < res.blob.size) {
        const ranged = await fetch(res.blob.downloadUrl || src.url!, { headers: { range: `bytes=${start}-${end}` } });
        const h = new Headers({ "content-type": mime, "content-length": String(end - start + 1), "content-range": `bytes ${start}-${end}/${res.blob.size}`, "accept-ranges": "bytes" });
        if (download) h.set("content-disposition", `attachment; filename="${name}"`);
        return new Response(ranged.body, { status: 206, headers: h });
      }
    }
    return new Response(res.stream, { headers });
  }
  const abs = mediaFilePath(src.file || "");
  const extra: Record<string, string> = {};
  if (download) extra["content-disposition"] = `attachment; filename="${name}"`;
  return serveFile(abs, req, extra);
}
