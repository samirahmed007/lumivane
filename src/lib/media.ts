import { authHeaders, jsonFetch, listProviders, resolveUrl, usable } from "./providers";
import { authStyleOf, urlForStyle } from "./auth";
import * as store from "./store";
import { ensureDirs, mimeOf } from "./paths";
import { mediaFilePath, removeMedia, storeMedia } from "./blob";
import { log, errMsg } from "./logbuf";
import type { MediaItem, ModelTest, Provider } from "./types";

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/webm": "webm" };

export { mediaFilePath };

/** Store a generated asset (on disk or in the blob store, depending on the platform). */
async function saveBuffer(id: string, buf: Buffer, mime: string) {
  ensureDirs();
  const file = `${id}.${EXT[mime.split(";")[0]] || "bin"}`;
  const stored = await storeMedia(file, buf, mime);
  return { file, url: stored.url, size: stored.size };
}

export function dataUrlToBuf(d: string): { buf: Buffer; mime: string } {
  const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(d);
  if (!m) throw new Error("Invalid data URL");
  return { mime: m[1], buf: Buffer.from(m[2], "base64") };
}

export async function pickMedia(kind: "image" | "video", name?: string): Promise<{ p: Provider; modelId: string } | null> {
  const providers = (await listProviders()).filter(usable);
  if (name && name !== "auto") {
    const i = name.indexOf("::") >= 0 ? name.indexOf("::") : name.indexOf("/");
    const sepLen = name.indexOf("::") >= 0 ? 2 : 1;
    for (const p of providers) {
      if (i > 0 && p.id === name.slice(0, i)) {
        const id = name.slice(i + sepLen);
        const m = p.models.find((x) => x.id === id && x.enabled);
        if (m) return { p, modelId: m.id };
      }
      const m = p.models.find((x) => x.id === name && x.enabled && x.kinds.includes(kind));
      if (m) return { p, modelId: m.id };
    }
    return null;
  }
  for (const p of providers) {
    const m = p.models.find((x) => x.enabled && x.kinds.includes(kind));
    if (m) return { p, modelId: m.id };
  }
  return null;
}

async function downloadTo(url: string, p?: Provider) {
  const r = await fetch(url, { headers: p && new URL(url).host === new URL(p.baseUrl).host ? authHeaders(p) : {} });
  if (!r.ok) throw new Error(`Download failed HTTP ${r.status}`);
  const mime = r.headers.get("content-type")?.split(";")[0] || mimeOf(url.split("?")[0]);
  return { buf: Buffer.from(await r.arrayBuffer()), mime };
}

export interface ImageParams {
  providerId: string;
  modelId: string;
  forcedId?: string;
  prompt: string;
  negative?: string;
  width?: number;
  height?: number;
  n?: number;
  seed?: number;
  quality?: string;
  style?: string;
  refs?: string[];
  sourceId?: string;
}

/** Free-tier providers such as Pollinations allow only one image per window. */
function pacingMs(p: Provider): number {
  return p.category === "free-nokey" ? 46_000 : 900;
}
/** Last image request timestamp per provider — enforces the free-tier window. */
const lastHit = new Map<string, number>();
/** Identifies this server process — jobs from a previous process are orphans. */
const INSTANCE = Math.random().toString(36).slice(2, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Multi-image generation becomes a background queue: the items are created
 * immediately (status queued) and rendered one after another with the right
 * pacing for the provider. The job survives a page reload and each item
 * updates in place.
 */
export async function submitImageBatch(prm: ImageParams): Promise<MediaItem[]> {
  const providers = await listProviders();
  const p = providers.find((x) => x.id === prm.providerId);
  if (!p) throw new Error("Provider not found");
  const n = Math.min(Math.max(prm.n || 1, 1), 8);
  const base = p.imageKind || "openai";
  const items: MediaItem[] = [];
  for (let i = 0; i < n; i++) {
    const id = store.uid("img_");
    const item: MediaItem = {
      id, kind: "image", prompt: prm.prompt, negative: prm.negative, providerId: p.id, providerName: p.name, modelId: prm.modelId,
      params: { width: prm.width || 1024, height: prm.height || 1024, seed: (prm.seed ?? Math.floor(Math.random() * 1e9)) + i, quality: prm.quality, style: prm.style, refs: prm.refs?.length || 0, index: i, batch: INSTANCE },
      status: "queued", progress: 0, createdAt: Date.now() + i, sourceId: prm.sourceId,
    };
    await store.put("media", id, item);
    items.push(item);
  }
  const gap = pacingMs(p);
  void (async () => {
    for (const item of items) {
      try {
        await update(item, { status: "running", progress: 5 });
        const res = await generateImage({ ...prm, n: 1, seed: item.params.seed as number, forcedId: item.id });
        const done = res[0];
        if (done) {
          await store.put("media", item.id, { ...done, id: item.id, createdAt: item.createdAt, status: "done", progress: 100 });
        }
      } catch (e) {
        log("error", "media", `Image ${item.id} failed`, errMsg(e));
        await update(item, { status: "error", error: errMsg(e).slice(0, 400) });
      }
      if (item !== items[items.length - 1]) await sleep(gap);
    }
    log("info", "media", `Batch of ${n} image(s) finished (${base})`);
  })();
  log("info", "media", `Queued ${n} image(s) → ${p.name} / ${prm.modelId}${gap > 5000 ? ` · ${Math.round(gap / 1000)}s pacing (free tier)` : ""}`);
  return items;
}

export async function generateImage(prm: ImageParams): Promise<MediaItem[]> {
  const providers = await listProviders();
  const p = providers.find((x) => x.id === prm.providerId);
  if (!p) throw new Error("Provider not found");
  const w = prm.width || 1024;
  const h = prm.height || 1024;
  const n = Math.min(Math.max(prm.n || 1, 1), 8);
  const prompt = [prm.style && prm.style !== "none" ? `${prm.style} style.` : "", prm.prompt].filter(Boolean).join(" ");
  const kind = p.imageKind || "openai";
  const results: { buf: Buffer; mime: string }[] = [];
  log("info", "media", `Image generation → ${p.name} / ${prm.modelId} (${w}x${h} ×${n})`);
  if (kind === "pollinations") {
    const errs: string[] = [];
    const paced = p.category === "free-nokey";
    for (let i = 0; i < n; i++) {
      const seed = (prm.seed ?? Math.floor(Math.random() * 1e9)) + i;
      const q = new URLSearchParams({ model: prm.modelId, width: String(w), height: String(h), seed: String(seed), nologo: "true", enhance: "false" });
      if (prm.negative) q.set("negative_prompt", prm.negative);
      const base = (p.endpoints.image || "https://image.pollinations.ai/prompt/{prompt}").replace("{prompt}", encodeURIComponent(prompt));
      let lastErr = "";
      for (let a = 0; a < 5; a++) {
        // Free tier: one image per window — wait it out precisely.
        if (paced) {
          const wait = 46_000 - (Date.now() - (lastHit.get(p.id) || 0));
          if (wait > 0) await sleep(wait);
          lastHit.set(p.id, Date.now());
        }
        const r = await fetch(`${base}?${q}`, { headers: authHeaders(p) });
        const ct = r.headers.get("content-type") || "";
        if (r.ok && ct.startsWith("image/")) {
          results.push({ buf: Buffer.from(await r.arrayBuffer()), mime: ct.split(";")[0] });
          lastErr = "";
          break;
        }
        const body = await r.text();
        lastErr = `HTTP ${r.status} ${body.slice(0, 200)}`;
        // Free tier quota reached: wait the window out instead of failing.
        if (r.status === 402 && /FREE_LIMIT/i.test(body)) {
          log("warn", "media", `Free-tier quota reached — waiting 46s before retrying (${p.name})`);
          continue;
        }
        await sleep(1500 * (a + 1));
      }
      // One flaky response must never discard the whole batch: keep what worked.
      if (lastErr) {
        errs.push(lastErr);
        log("warn", "media", `Pollinations image ${i + 1}/${n} failed: ${lastErr.slice(0, 120)}`);
      }
      if (i < n - 1) await new Promise((res) => setTimeout(res, 900));
    }
    if (!results.length) throw new Error(`Pollinations: ${errs[0] || "no image returned"}`);
    if (errs.length) log("warn", "media", `Pollinations: ${errs.length}/${n} image(s) failed, ${results.length} succeeded`);
  } else if (kind === "fal") {
    const body: Record<string, unknown> = { prompt: prm.negative ? `${prompt}. Avoid: ${prm.negative}` : prompt, image_size: { width: w, height: h }, num_images: n };
    if (prm.seed != null) body.seed = prm.seed;
    if (prm.refs?.[0]) body.image_url = prm.refs[0];
    const url = (p.endpoints.image || "https://fal.run/{model}").replace("{model}", prm.modelId);
    const { res, json, text } = await jsonFetch(url, { method: "POST", headers: authHeaders(p), body: JSON.stringify(body), timeoutMs: 300000 });
    if (!res.ok) throw new Error(`fal HTTP ${res.status}: ${text.slice(0, 400)}`);
    const imgs = ((json as Record<string, unknown>).images as { url: string }[]) || [];
    for (const im of imgs) results.push(await downloadTo(im.url));
  } else {
    let r: Response;
    const size = `${w}x${h}`;
    if (prm.refs?.length && p.endpoints.imageEdit) {
      const fd = new FormData();
      fd.set("model", prm.modelId);
      fd.set("prompt", prompt);
      fd.set("n", String(n));
      fd.set("size", size);
      prm.refs.forEach((d) => {
        const { buf, mime } = dataUrlToBuf(d);
        fd.append(prm.refs!.length > 1 ? "image[]" : "image", new Blob([new Uint8Array(buf)], { type: mime }), `ref.${EXT[mime] || "png"}`);
      });
      const hdr = authHeaders(p);
      delete hdr["content-type"];
      r = await fetch(urlForStyle(p, p.endpoints.imageEdit, authStyleOf(p)), { method: "POST", headers: hdr, body: fd });
    } else {
      const body: Record<string, unknown> = { model: prm.modelId, prompt: prm.negative ? `${prompt}\nAvoid: ${prm.negative}` : prompt, n, size };
      if (prm.quality) body.quality = prm.quality;
      r = await fetch(urlForStyle(p, p.endpoints.image || "/images/generations", authStyleOf(p)), { method: "POST", headers: authHeaders(p), body: JSON.stringify(body) });
    }
    const text = await r.text();
    if (!r.ok) throw new Error(`${p.name} image HTTP ${r.status}: ${text.slice(0, 500)}`);
    const j = JSON.parse(text) as { data?: { b64_json?: string; url?: string }[] };
    for (const d of j.data || []) {
      if (d.b64_json) results.push({ buf: Buffer.from(d.b64_json, "base64"), mime: "image/png" });
      else if (d.url) results.push(await downloadTo(d.url, p));
    }
  }
  if (!results.length) throw new Error("Provider returned no images");
  const items: MediaItem[] = [];
  for (const [i, r] of results.entries()) {
    const id = prm.forcedId || store.uid("img_");
    const saved = await saveBuffer(id, r.buf, r.mime);
    const item: MediaItem = {
      id, kind: "image", prompt: prm.prompt, negative: prm.negative, providerId: p.id, providerName: p.name, modelId: prm.modelId,
      params: { width: w, height: h, seed: prm.seed, quality: prm.quality, style: prm.style, refs: prm.refs?.length || 0, index: i },
      file: saved.file, url: saved.url, size: saved.size, mime: r.mime, status: "done", createdAt: Date.now() + i, sourceId: prm.sourceId,
    };
    await store.put("media", id, item);
    items.push(item);
  }
  return items;
}

export async function testImageModel(p: Provider, modelId: string): Promise<ModelTest> {
  const t0 = Date.now();
  try {
    const items = await generateImage({ providerId: p.id, modelId, prompt: "a small red circle on white background", width: 256, height: 256, n: 1 });
    for (const it of items) {
      await store.del("media", it.id);
      if (it.file) await removeMedia(it.file);
    }
    return { at: Date.now(), chat: true, latency: Date.now() - t0, note: "Image generation OK" };
  } catch (e) {
    return { at: Date.now(), chat: false, latency: Date.now() - t0, error: errMsg(e).slice(0, 400) };
  }
}

/* ───────────── Video jobs ───────────── */
export interface VideoParams {
  providerId: string;
  modelId: string;
  prompt: string;
  negative?: string;
  seconds?: number;
  aspect?: string;
  resolution?: string;
  seed?: number;
  image?: string; // data URL (image-to-video / extension start frame)
  sourceId?: string;
  extendedFrom?: string;
}

const g = globalThis as typeof globalThis & { __lmvPoll?: Set<string> };
const polling = (g.__lmvPoll ??= new Set());

export async function submitVideo(prm: VideoParams): Promise<MediaItem> {
  const providers = await listProviders();
  const p = providers.find((x) => x.id === prm.providerId);
  if (!p) throw new Error("Provider not found");
  const id = store.uid("vid_");
  const item: MediaItem = {
    id, kind: "video", prompt: prm.prompt, negative: prm.negative, providerId: p.id, providerName: p.name, modelId: prm.modelId,
    params: { seconds: prm.seconds, aspect: prm.aspect, resolution: prm.resolution, seed: prm.seed, hasImage: !!prm.image },
    status: "queued", progress: 0, createdAt: Date.now(), sourceId: prm.sourceId, extendedFrom: prm.extendedFrom,
  };
  await store.put("media", id, item);
  void runVideo(item, p, prm);
  return item;
}

function findUrl(o: unknown, depth = 0): string | undefined {
  if (!o || depth > 5) return undefined;
  if (typeof o === "string") return /^https?:\/\/.+\.(mp4|webm|mov)(\?|$)/i.test(o) ? o : undefined;
  if (Array.isArray(o)) for (const x of o) { const r = findUrl(x, depth + 1); if (r) return r; }
  if (typeof o === "object") {
    const r = o as Record<string, unknown>;
    for (const k of ["video_url", "url", "output", "video", "result", "videos", "data", "file_url"]) {
      const v = r[k];
      if (typeof v === "string" && /^https?:\/\//.test(v)) return v;
      const f = findUrl(v, depth + 1);
      if (f) return f;
    }
    for (const v of Object.values(r)) { const f = findUrl(v, depth + 1); if (f) return f; }
  }
  return undefined;
}

async function update(item: MediaItem, patch: Partial<MediaItem>) {
  Object.assign(item, patch);
  await store.put("media", item.id, item);
}

async function runVideo(item: MediaItem, p: Provider, prm: VideoParams) {
  polling.add(item.id);
  try {
    await update(item, { status: "running", progress: 2 });
    const kind = p.videoKind || "generic";
    const sizeMap: Record<string, string> = { "16:9": "1280x720", "9:16": "720x1280", "1:1": "1024x1024", "4:3": "1024x768", "3:4": "768x1024" };
    let submitUrl = "";
    let bodyInit: BodyInit;
    let headers = authHeaders(p);
    if (kind === "openai") {
      submitUrl = urlForStyle(p, p.endpoints.video || "/videos", authStyleOf(p));
      const fd = new FormData();
      fd.set("model", prm.modelId);
      fd.set("prompt", prm.prompt);
      if (prm.seconds) fd.set("seconds", String(prm.seconds));
      fd.set("size", sizeMap[prm.aspect || "16:9"] || "1280x720");
      if (prm.image) {
        const { buf, mime } = dataUrlToBuf(prm.image);
        fd.set("input_reference", new Blob([new Uint8Array(buf)], { type: mime }), "reference.png");
      }
      delete headers["content-type"];
      bodyInit = fd;
    } else if (kind === "fal") {
      submitUrl = (p.endpoints.video || "https://queue.fal.run/{model}").replace("{model}", prm.modelId);
      const b: Record<string, unknown> = { prompt: prm.prompt, duration: String(prm.seconds || 5), aspect_ratio: prm.aspect || "16:9" };
      if (prm.negative) b.negative_prompt = prm.negative;
      if (prm.seed != null) b.seed = prm.seed;
      if (prm.image) b.image_url = prm.image;
      bodyInit = JSON.stringify(b);
    } else {
      submitUrl = urlForStyle(p, p.endpoints.video || "/videos", authStyleOf(p));
      const b: Record<string, unknown> = { model: prm.modelId, prompt: prm.prompt, duration: prm.seconds || 5, seconds: prm.seconds || 5, aspect_ratio: prm.aspect || "16:9", resolution: prm.resolution, size: sizeMap[prm.aspect || "16:9"] };
      if (prm.negative) b.negative_prompt = prm.negative;
      if (prm.seed != null) b.seed = prm.seed;
      if (prm.image) { b.image = prm.image; b.image_url = prm.image; }
      bodyInit = JSON.stringify(b);
    }
    log("info", "media", `Video job submitted → ${p.name} / ${prm.modelId}`);
    const sub = await fetch(submitUrl, { method: "POST", headers, body: bodyInit });
    const subText = await sub.text();
    if (!sub.ok) throw new Error(`${p.name} video HTTP ${sub.status}: ${subText.slice(0, 500)}`);
    let sj: Record<string, any> = {};
    try { sj = JSON.parse(subText); } catch { /* ignore */ }
    const remoteId = String(sj.id || sj.request_id || sj.task_id || sj.job_id || sj.generation_id || "");
    let statusUrl: string | undefined = sj.status_url;
    let resultUrl: string | undefined = sj.response_url;
    if (!statusUrl && remoteId) statusUrl = resolveUrl(p, (p.endpoints.videoStatus || (p.endpoints.video || "/videos") + "/{id}").replace("{id}", remoteId));
    await update(item, { remoteId, remoteStatusUrl: statusUrl, remoteResultUrl: resultUrl });
    let direct = findUrl(sj);
    const deadline = Date.now() + 40 * 60 * 1000;
    while (!direct && Date.now() < deadline) {
      if (!statusUrl) throw new Error("Provider did not return a job id or a result URL");
      await new Promise((r) => setTimeout(r, 5000));
      const st = await jsonFetch(statusUrl, { headers: authHeaders(p), timeoutMs: 30000 });
      if (!st.res.ok && st.res.status >= 400 && st.res.status < 500 && st.res.status !== 429) throw new Error(`Status HTTP ${st.res.status}: ${st.text.slice(0, 300)}`);
      const j = (st.json || {}) as Record<string, any>;
      const status = String(j.status || j.state || "").toLowerCase();
      const pr = typeof j.progress === "number" ? (j.progress <= 1 ? j.progress * 100 : j.progress) : undefined;
      await update(item, { progress: Math.min(95, pr ?? Math.min(90, (item.progress || 2) + 3)) });
      if (/fail|error|cancel|reject/.test(status)) throw new Error(`Provider job ${status}: ${JSON.stringify(j.error || j.detail || j).slice(0, 400)}`);
      if (/complete|succe|done|finish|ready/.test(status)) {
        direct = findUrl(j);
        if (!direct && resultUrl) {
          const rr = await jsonFetch(resultUrl, { headers: authHeaders(p), timeoutMs: 30000 });
          direct = findUrl(rr.json);
        }
        if (!direct && kind === "openai") direct = resolveUrl(p, (p.endpoints.video || "/videos") + `/${remoteId}/content`);
        // OpenAI-style APIs also serve the clip next to its status when the status carries no URL.
        else if (!direct && statusUrl && new URL(statusUrl).host === new URL(p.baseUrl).host) direct = statusUrl.replace(/\/$/, "") + "/content";
        if (!direct) throw new Error("Job completed but no video URL found: " + st.text.slice(0, 300));
      }
    }
    if (!direct) throw new Error("Video generation timed out after 40 minutes");
    const dl = await downloadTo(direct, p);
    const mime = dl.mime.startsWith("video/") ? dl.mime : "video/mp4";
    const saved = await saveBuffer(item.id, dl.buf, mime);
    await update(item, { status: "done", progress: 100, file: saved.file, url: saved.url, size: saved.size, mime });
    log("info", "media", `Video ready (${(dl.buf.length / 1e6).toFixed(1)} MB) from ${p.name}`);
  } catch (e) {
    await update(item, { status: "error", error: errMsg(e).slice(0, 800) });
    log("error", "media", `Video generation failed: ${p.name} / ${prm.modelId}`, errMsg(e));
  } finally {
    polling.delete(item.id);
  }
}

export async function listMedia(): Promise<MediaItem[]> {
  const all = await store.list<MediaItem>("media");
  // jobs left "running" after a server restart cannot be resumed without provider ids; mark them.
  for (const it of all) {
    if (it.kind === "video" && (it.status === "running" || it.status === "queued") && !polling.has(it.id) && Date.now() - it.createdAt > 60_000) {
      await update(it, { status: "error", error: "Job interrupted (server restarted). Please resubmit." });
    }
    // Queued image batches belong to the process that created them: after a
    // restart the worker is gone, so the job is flagged instead of hanging.
    if (it.kind === "image" && (it.status === "running" || it.status === "queued") && it.params.batch !== INSTANCE) {
      await update(it, { status: "error", error: "Generation was interrupted (the app restarted). Please generate again." });
    }
  }
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteMedia(id: string) {
  const it = await store.get<MediaItem>("media", id);
  if (it?.file) await removeMedia(it.file);
  await store.del("media", id);
}
