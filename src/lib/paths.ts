import os from "node:os";
import path from "node:path";
import fs from "node:fs";

export const DATA_DIR = process.env.LUMIVANE_DATA || path.join(os.homedir(), ".lumivane");
export const WORKSPACE_ROOT = process.env.WORKSPACE_DIR || path.join(os.homedir(), "lumivane-workspace");
export const MEDIA_DIR = path.join(DATA_DIR, "media");
export const PUBLISH_DIR = path.join(DATA_DIR, "published");

export function ensureDirs() {
  // A serverless function has no persistent file system: the folders cannot be
  // created there, but the app keeps working with the database and blob store.
  for (const d of [DATA_DIR, WORKSPACE_ROOT, MEDIA_DIR, PUBLISH_DIR]) {
    try {
      fs.mkdirSync(d, { recursive: true });
    } catch {
      /* read-only file system (cloud) */
    }
  }
}

const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  json: "application/json", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  gif: "image/gif", webp: "image/webp", ico: "image/x-icon", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mp3: "audio/mpeg", wav: "audio/wav",
  pdf: "application/pdf", zip: "application/zip", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", xml: "application/xml", csv: "text/csv; charset=utf-8", wasm: "application/wasm",
  ts: "text/plain; charset=utf-8", tsx: "text/plain; charset=utf-8", map: "application/json",
};
export function mimeOf(file: string) {
  const ext = file.split(".").pop()?.toLowerCase() || "";
  return MIME[ext] || "application/octet-stream";
}

/** Serve a file with Range support (needed for <video>). */
export function serveFile(file: string, req: Request, extra: Record<string, string> = {}): Response {
  let st: fs.Stats;
  try {
    st = fs.statSync(/*turbopackIgnore: true*/ file);
    if (!st.isFile()) throw new Error("not a file");
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const type = mimeOf(file);
  const range = req.headers.get("range");
  const headers: Record<string, string> = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-cache", ...extra };
  const toWeb = (s: fs.ReadStream) =>
    new ReadableStream({
      start(c) {
        s.on("data", (d) => c.enqueue(new Uint8Array(d as Buffer)));
        s.on("end", () => c.close());
        s.on("error", (e) => c.error(e));
      },
      cancel() {
        s.destroy();
      },
    });
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const start = m[1] ? parseInt(m[1]) : 0;
      const end = m[2] ? Math.min(parseInt(m[2]), st.size - 1) : st.size - 1;
      if (start <= end && start < st.size) {
        headers["content-range"] = `bytes ${start}-${end}/${st.size}`;
        headers["content-length"] = String(end - start + 1);
        return new Response(toWeb(fs.createReadStream(file, { start, end })), { status: 206, headers });
      }
    }
  }
  headers["content-length"] = String(st.size);
  return new Response(toWeb(fs.createReadStream(file)), { status: 200, headers });
}
