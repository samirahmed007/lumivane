#!/usr/bin/env node
// A local stand-in for a video generation API, used only by scripts/verify_studio.sh.
// It speaks the three request styles the app supports (generic JSON, fal queue, OpenAI /videos),
// reports "processing" on the first status poll and "completed" on the next, and serves a small
// test clip. Every submit is appended to requests.jsonl next to this file.
//   node scripts/media/mock_video_server.mjs            (port 13099)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.MOCK_PORT || 13099);
const HERE = path.dirname(new URL(import.meta.url).pathname);
const VIDEO = path.join(HERE, "out.mp4");
const LOG = path.join(HERE, "requests.jsonl");
const BASE = `http://127.0.0.1:${PORT}`;
const polls = new Map();
const jobs = new Map();
let n = 0;
const kindOf = (url, contentType) => (url.startsWith("/fal/") ? "fal queue" : /^multipart\/form-data/i.test(contentType || "") ? "OpenAI-style multipart" : "generic JSON");
// A generic-style job submitted to /videos-with-url reports its download link in the status;
// the others only say "completed" and leave finding the clip to the app.
const withUrl = (url) => url === "/videos-with-url";

function record(req, body) {
  const url = new URL(req.url, BASE);
  const raw = body.toString("utf8");
  const multipart = /^multipart\/form-data/i.test(req.headers["content-type"] || "");
  const part = (name) => {
    const i = raw.indexOf(`name="${name}"`);
    if (i < 0) return undefined;
    return raw.slice(raw.indexOf("\r\n\r\n", i) + 4).split("\r\n------")[0];
  };
  let j = {};
  try { j = JSON.parse(raw); } catch { /* multipart */ }
  const image = multipart ? (raw.includes('name="input_reference"') ? "file:input_reference" : undefined) : j.image || j.image_url;
  n += 1;
  const row = {
    n, method: req.method, path: url.pathname, kind: kindOf(url.pathname, req.headers["content-type"]), withUrl: withUrl(url.pathname), contentType: (req.headers["content-type"] || "").split(";")[0],
    prompt: multipart ? part("prompt") : j.prompt, seconds: multipart ? part("seconds") : j.seconds, duration: j.duration, size: multipart ? part("size") : j.size, aspect_ratio: j.aspect_ratio,
    model: multipart ? part("model") : j.model, resolution: j.resolution, hasImage: !!image, bytes: body.length,
  };
  if (typeof image === "string" && image.startsWith("data:")) {
    row.imageMeta = image.slice(0, image.indexOf(","));
    row.imageBytes = Math.round((image.length - image.indexOf(",") - 1) * 0.75);
    fs.writeFileSync(path.join(HERE, `frame-${n}.txt`), image);
  }
  fs.appendFileSync(LOG, JSON.stringify(row) + "\n");
  return row;
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, BASE);
    const send = (code, body, type = "application/json", headers = {}) => {
      res.writeHead(code, { "content-type": type, "cache-control": "no-store", ...headers });
      res.end(body);
    };
    if (url.pathname === "/__reset") { polls.clear(); n = 0; try { fs.rmSync(LOG); } catch { /* no log yet */ } return send(200, '{"ok":true}'); }
    if (url.pathname === "/__stats") return send(200, JSON.stringify({ n }));
    if (req.method === "POST" && ["/videos", "/videos-with-url"].includes(url.pathname) || (req.method === "POST" && url.pathname.startsWith("/fal/"))) {
      const chunks = [];
      req.on("data", (d) => chunks.push(d));
      req.on("end", () => {
        const row = record(req, Buffer.concat(chunks));
        if (row.kind === "fal queue") {
          // fal queue: a request id plus the URLs to poll and to fetch the result from.
          return send(200, JSON.stringify({ request_id: row.n, status_url: `${BASE}/fal/requests/${row.n}/status`, response_url: `${BASE}/fal/requests/${row.n}` }));
        }
        // OpenAI /videos and the generic style: a job id; the status is read from /videos/{id}.
        jobs.set(`job_${row.n}`, row.withUrl);
        return send(200, JSON.stringify({ id: `job_${row.n}` }));
      });
      return undefined;
    }
    const status = /^\/videos\/(job_\d+)$/.exec(url.pathname);
    const falStatus = /^\/fal\/requests\/(\d+)\/status$/.exec(url.pathname);
    if (status || falStatus) {
      const key = (status || falStatus)[1];
      const seen = (polls.get(key) || 0) + 1;
      polls.set(key, seen);
      if (seen < 2) return send(200, JSON.stringify(falStatus ? { status: "IN_QUEUE" } : { status: "processing", progress: 40 }));
      if (falStatus) return send(200, JSON.stringify({ status: "COMPLETED" }));
      return send(200, JSON.stringify({ status: "completed", ...(jobs.get(key) ? { video_url: `${BASE}/files/out.mp4` } : {}) }));
    }
    if (/^\/fal\/requests\/\d+$/.test(url.pathname)) return send(200, JSON.stringify({ video: { url: `${BASE}/files/out.mp4` } }));
    const content = /^\/videos\/(job_\d+)\/content$/.exec(url.pathname);
    if (content || url.pathname === "/files/out.mp4") {
      const buf = fs.readFileSync(VIDEO);
      return send(200, buf, "video/mp4", { "content-length": String(buf.length) });
    }
    return send(404, '{"error":"not found"}');
  })
  .listen(PORT, "127.0.0.1", () => console.log(`mock video API listening on ${BASE}`));
