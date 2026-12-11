import fs from "node:fs";
import path from "node:path";
import { PUBLISH_DIR, mimeOf, serveFile } from "./paths";
import * as store from "./store";
import * as cloudfs from "./cloudfs";
import { runOnBridge } from "./bridge";
import { log, errMsg } from "./logbuf";

/* ──────────────────────────────────────────────────────────────
   Published sites.

   A site published from a workspace must stay reachable in every
   installation:

     • self-hosted / desktop → a folder in the data directory
     • cloud                  → the files live in the media store
     • cloud + connector      → a folder on the connected machine

   The record in the store says where the files are.
   ────────────────────────────────────────────────────────────── */

export interface Published {
  id: string;
  slug: string;
  /** The folder on disk (self-hosted / desktop). */
  dir?: string;
  /** The cloud project that holds the files (cloud deployment). */
  projectId?: string;
  /** The connected machine that holds the files. */
  bridge?: string;
  /** The name of the machine, shown in the interface. */
  machine?: string;
  at: number;
}

export async function listPublished(): Promise<Published[]> {
  const all = await store.list<Published>("published");
  return all.sort((a, b) => b.at - a.at);
}

export async function getPublished(slug: string): Promise<Published | null> {
  return store.get<Published>("published", slug);
}

export async function putPublished(rec: Published): Promise<Published> {
  return store.put("published", rec.id, rec);
}

export async function deletePublished(slug: string): Promise<void> {
  const rec = await getPublished(slug);
  if (!rec) return;
  try {
    if (rec.projectId) await cloudfs.cloudDeleteFolder(rec.projectId, `published/${slug}`);
    else if (rec.bridge) await runOnBridge(rec.bridge, "fs.delete", { path: path.posix.join(rec.dir || ".", slug), recursive: true }).catch(() => undefined);
    else fs.rmSync(path.join(PUBLISH_DIR, path.basename(slug)), { recursive: true, force: true });
  } catch (e) {
    log("warn", "workspace", `Could not remove the published site ${slug}`, errMsg(e));
  }
  await store.del("published", slug);
}

/** Read one file of a published site. Returns null when it does not exist. */
export async function readPublished(rec: Published, rel: string): Promise<{ data: Buffer; size: number } | null> {
  const clean = String(rel || "").replace(/\\/g, "/").split("/").filter((s) => s && s !== "." && s !== "..").join("/");
  if (rec.projectId) {
    const r = await cloudfs.cloudRead(rec.projectId, `published/${rec.slug}/${clean}`);
    return r ? { data: r.data, size: r.size } : null;
  }
  if (rec.bridge) {
    try {
      const r = await runOnBridge<{ data: string; size: number }>(rec.bridge, "fs.read", { path: path.posix.join(rec.dir || ".", rec.slug, clean), maxBytes: 25_000_000 });
      return { data: Buffer.from(r.data || "", "base64"), size: r.size || 0 };
    } catch {
      return null;
    }
  }
  const root = path.join(PUBLISH_DIR, path.basename(rec.slug));
  const file = path.resolve(root, clean || "index.html");
  if (!file.startsWith(root)) return null;
  try {
    if (!fs.statSync(/*turbopackIgnore: true*/ file).isFile()) return null;
    return { data: fs.readFileSync(/*turbopackIgnore: true*/ file), size: fs.statSync(/*turbopackIgnore: true*/ file).size };
  } catch {
    return null;
  }
}

/**
 * Serve a published site. The URL of the site is the same everywhere:
 * `/p/<slug>/`.
 */
export async function servePublished(slug: string, rel: string, req: Request): Promise<Response> {
  const rec = await getPublished(slug);
  if (!rec) return new Response("Not found", { status: 404 });
  const clean = String(rel || "").replace(/\\/g, "/").split("/").filter((s) => s && s !== "." && s !== "..").join("/");

  // A folder in the data directory — served directly (range requests, etc.).
  if (!rec.projectId && !rec.bridge) {
    const root = path.join(PUBLISH_DIR, path.basename(slug));
    let file = path.resolve(root, clean || "index.html");
    if (!file.startsWith(root)) return new Response("Forbidden", { status: 403 });
    let isDir = false;
    try {
      isDir = fs.statSync(/*turbopackIgnore: true*/ file).isDirectory();
    } catch {
      /* not found */
    }
    if (isDir) file = path.join(file, "index.html");
    if (!fs.existsSync(/*turbopackIgnore: true*/ file)) {
      const alt = path.join(root, clean + ".html");
      if (fs.existsSync(/*turbopackIgnore: true*/ alt)) file = alt;
      else if (!path.extname(clean)) file = path.join(root, "index.html");
    }
    return serveFile(file, req);
  }

  // Cloud / connector — the bytes come from the store.
  let target = clean;
  const probe = await readPublished(rec, target);
  if (!probe && !path.extname(target)) target = target ? `${target}/index.html` : "index.html";
  let file = await readPublished(rec, target);
  let name = target;
  if (!file) {
    const alt = await readPublished(rec, `${target}.html`);
    if (!alt) return new Response("Not found", { status: 404 });
    file = alt;
    name = `${target}.html`;
  }
  return new Response(new Uint8Array(file.data), { headers: { "content-type": mimeOf(name), "cache-control": "no-cache" } });
}
