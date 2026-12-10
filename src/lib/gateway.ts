import { listCombos, listProviders, usable } from "./providers";
import { resolveModelName, routeFetch, estTokens } from "./llm";
import { generateImage, pickMedia, submitVideo, dataUrlToBuf } from "./media";
import { getSettings, list, put, get } from "./store";
import { readMedia, serveMedia } from "./blob";
import { log, errMsg } from "./logbuf";
import type { ApiKey, MediaItem } from "./types";
import { UpstreamError } from "./providers";
import fs from "node:fs";

type J = Record<string, any>;

const json = (o: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...headers } });
const errJson = (status: number, message: string, type = "api_error") => json({ type: "error", error: { type, message, code: status }, message }, status);

async function authorize(req: Request): Promise<Response | null> {
  const s = await getSettings();
  if (!s.gatewayRequireAuth) return null;
  const tok = req.headers.get("x-api-key") || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const keys = await list<ApiKey>("apikeys");
  const k = keys.find((x) => x.enabled && x.key === tok);
  if (!k) return errJson(401, "Invalid or missing API key. Create one in Lumivane → API Keys.", "authentication_error");
  if (!k.lastUsedAt || Date.now() - k.lastUsedAt > 15000) void put("apikeys", k.id, { ...k, lastUsedAt: Date.now(), uses: (k.uses || 0) + 1 });
  return null;
}

/* ───────────── Anthropic ⇄ OpenAI translation ───────────── */
const textOf = (c: unknown): string => (typeof c === "string" ? c : Array.isArray(c) ? c.map((b: J) => (b.type === "text" ? b.text : b.type === "image" ? "[image]" : "")).join("\n") : "");

function anthropicToOpenAI(b: J): J {
  const messages: J[] = [];
  if (b.system) messages.push({ role: "system", content: textOf(b.system) });
  for (const m of b.messages || []) {
    if (typeof m.content === "string") {
      messages.push({ role: m.role, content: m.content });
      continue;
    }
    const blocks: J[] = m.content || [];
    if (m.role === "user") {
      const parts: J[] = [];
      for (const bl of blocks) {
        if (bl.type === "tool_result") messages.push({ role: "tool", tool_call_id: bl.tool_use_id, content: textOf(bl.content) || (bl.is_error ? "Error" : "") });
        else if (bl.type === "text") parts.push({ type: "text", text: bl.text });
        else if (bl.type === "image") parts.push({ type: "image_url", image_url: { url: bl.source?.type === "base64" ? `data:${bl.source.media_type};base64,${bl.source.data}` : bl.source?.url } });
      }
      if (parts.length) messages.push({ role: "user", content: parts.length === 1 && parts[0].type === "text" ? parts[0].text : parts });
    } else {
      const text = blocks.filter((x) => x.type === "text").map((x) => x.text).join("");
      const calls = blocks.filter((x) => x.type === "tool_use").map((x) => ({ id: x.id, type: "function", function: { name: x.name, arguments: JSON.stringify(x.input || {}) } }));
      const msg: J = { role: "assistant", content: text || (calls.length ? null : "") };
      if (calls.length) msg.tool_calls = calls;
      messages.push(msg);
    }
  }
  const out: J = { messages };
  if (b.max_tokens) out.max_tokens = b.max_tokens;
  if (b.temperature != null) out.temperature = b.temperature;
  if (b.top_p != null) out.top_p = b.top_p;
  if (b.stop_sequences?.length) out.stop = b.stop_sequences;
  if (b.tools?.length) out.tools = b.tools.map((t: J) => ({ type: "function", function: { name: t.name, description: t.description || "", parameters: t.input_schema || { type: "object", properties: {} } } }));
  if (b.tool_choice) {
    const tc = b.tool_choice;
    out.tool_choice = tc.type === "any" ? "required" : tc.type === "tool" ? { type: "function", function: { name: tc.name } } : tc.type === "none" ? "none" : "auto";
  }
  return out;
}

const stopMap = (r: string) => (r === "length" ? "max_tokens" : r === "tool_calls" || r === "function_call" ? "tool_use" : "end_turn");
const rid = () => Math.random().toString(36).slice(2, 12);

function openAIToAnthropic(j: J, model: string): J {
  const ch = j.choices?.[0] || {};
  const msg = ch.message || {};
  const content: J[] = [];
  if (msg.content) content.push({ type: "text", text: String(msg.content) });
  for (const tc of msg.tool_calls || []) {
    let input: unknown = {};
    try { input = JSON.parse(tc.function?.arguments || "{}"); } catch { /* keep {} */ }
    content.push({ type: "tool_use", id: tc.id || "toolu_" + rid(), name: tc.function?.name, input });
  }
  if (!content.length) content.push({ type: "text", text: "" });
  return { id: "msg_" + rid(), type: "message", role: "assistant", model, content, stop_reason: stopMap(ch.finish_reason || "stop"), stop_sequence: null, usage: { input_tokens: j.usage?.prompt_tokens || 0, output_tokens: j.usage?.completion_tokens || 0 } };
}

function anthropicStream(up: Response, model: string, inputTokens: number, onDone?: () => void): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const send = (event: string, data: J) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      send("message_start", { type: "message_start", message: { id: "msg_" + rid(), type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: inputTokens, output_tokens: 1 } } });
      send("ping", { type: "ping" });
      let idx = -1;
      let cur: "text" | "tool" | null = null;
      const toolBlocks = new Map<number, string>();
      let finish = "stop";
      let outChars = 0;
      let outTokens = 0;
      const close = () => {
        if (cur) send("content_block_stop", { type: "content_block_stop", index: idx });
        cur = null;
      };
      const reader = up.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).replace(/\r$/, "");
            buf = buf.slice(i + 1);
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            let c: J;
            try { c = JSON.parse(data); } catch { continue; }
            if (c.error) throw new Error(c.error.message || JSON.stringify(c.error));
            if (c.usage?.completion_tokens) outTokens = c.usage.completion_tokens;
            const ch = c.choices?.[0];
            if (!ch) continue;
            const d = ch.delta || {};
            if (typeof d.content === "string" && d.content) {
              if (cur !== "text") {
                close();
                idx++;
                cur = "text";
                send("content_block_start", { type: "content_block_start", index: idx, content_block: { type: "text", text: "" } });
              }
              outChars += d.content.length;
              send("content_block_delta", { type: "content_block_delta", index: idx, delta: { type: "text_delta", text: d.content } });
            }
            for (const tc of d.tool_calls || []) {
              const key = tc.index ?? 0;
              const known = toolBlocks.get(key);
              if (!known || (tc.id && tc.id !== known)) {
                close();
                idx++;
                cur = "tool";
                const id = tc.id || "toolu_" + rid();
                toolBlocks.set(key, id);
                send("content_block_start", { type: "content_block_start", index: idx, content_block: { type: "tool_use", id, name: tc.function?.name || "tool", input: {} } });
              }
              const a = tc.function?.arguments;
              if (a) {
                outChars += a.length;
                send("content_block_delta", { type: "content_block_delta", index: idx, delta: { type: "input_json_delta", partial_json: a } });
              }
            }
            if (ch.finish_reason) finish = ch.finish_reason;
          }
        }
        if (idx < 0) {
          idx = 0;
          cur = "text";
          send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
        }
        close();
        send("message_delta", { type: "message_delta", delta: { stop_reason: toolBlocks.size ? "tool_use" : stopMap(finish), stop_sequence: null }, usage: { output_tokens: outTokens || Math.ceil(outChars / 3.5) } });
        send("message_stop", { type: "message_stop" });
      } catch (e) {
        log("error", "gateway", "Anthropic stream failed", errMsg(e));
        send("error", { type: "error", error: { type: "api_error", message: errMsg(e) } });
      } finally {
        onDone?.();
        controller.close();
      }
    },
    cancel() {
      up.body?.cancel().catch(() => undefined);
    },
  });
}

/* ───────────── Handlers ───────────── */
export async function handleV1(req: Request, segs: string[]): Promise<Response> {
  const route = segs.join("/");
  const method = req.method;
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
  try {
    if (route === "" || route === "health") return json({ ok: true, name: "Lumivane gateway" }, 200, cors());
    const bad = await authorize(req);
    if (bad) return withCors(bad);
    let res: Response;
    if (route === "models" && method === "GET") res = await models();
    else if (route === "chat/completions" && method === "POST") res = await chatCompletions(req);
    else if (route === "messages" && method === "POST") res = await messages(req);
    else if (route === "messages/count_tokens" && method === "POST") {
      const b = await req.json();
      res = json({ input_tokens: estTokens(JSON.stringify(b.messages || []) + textOf(b.system) + JSON.stringify(b.tools || [])) });
    } else if (route === "images/generations" && method === "POST") res = await images(req);
    else if ((route === "videos" || route === "video/generations") && method === "POST") res = await videosCreate(req);
    else if (/^videos\/[^/]+$/.test(route) && method === "GET") res = await videoGet(segs[1]);
    else if (/^videos\/[^/]+\/content$/.test(route) && method === "GET") res = await videoContent(req, segs[1]);
    else res = errJson(404, `Unknown gateway route: ${method} /v1/${route}`, "not_found_error");
    return withCors(res);
  } catch (e) {
    const status = e instanceof UpstreamError && e.status >= 400 && e.status < 600 && e.status !== 0 ? e.status : 502;
    log("error", "gateway", `Gateway ${method} /v1/${route} failed`, errMsg(e));
    return withCors(errJson(status, errMsg(e)));
  }
}

function cors(): Record<string, string> {
  return { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
}
function withCors(r: Response) {
  const h = new Headers(r.headers);
  for (const [k, v] of Object.entries(cors())) h.set(k, v);
  return new Response(r.body, { status: r.status, headers: h });
}

async function models() {
  const data: J[] = [];
  const mk = (id: string, owner: string, extra: J = {}) => data.push({ id, object: "model", type: "model", display_name: id, created: 1735689600, created_at: "2025-01-01T00:00:00Z", owned_by: owner, ...extra });
  mk("auto", "lumivane", { description: "Automatic fallback chain" });
  for (const c of await listCombos()) if (c.enabled) mk(c.name, "lumivane-combo", { description: c.description || `Combo of ${c.targets.length} models` });
  for (const p of await listProviders()) {
    if (!usable(p)) continue;
    for (const m of p.models) if (m.enabled) mk(`${p.id}/${m.id}`, p.id, { kinds: m.kinds });
  }
  return json({ object: "list", data, has_more: false, first_id: data[0]?.id, last_id: data[data.length - 1]?.id });
}

async function chatCompletions(req: Request) {
  const body: J = await req.json();
  const name = String(body.model || "auto");
  const { ref, known } = await resolveModelName(name);
  const s = await getSettings();
  if (!known && s.gatewayUnknownModel === "error") return errJson(404, `Model '${name}' not found`, "not_found_error");
  const stream = !!body.stream;
  const { model: _m, stream: _s, ...rest } = body;
  void _m; void _s;
  const { res, p, m } = await routeFetch(ref, rest, stream, req.signal);
  log("info", "gateway", `chat → ${name} served by ${p.name} / ${m.id}${stream ? " (stream)" : ""}`);
  const headers = { "x-lumivane-provider": p.id, "x-lumivane-model": m.id };
  if (stream) return new Response(res.body, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", ...headers } });
  const j = (await res.json()) as J;
  j.model = name;
  j.x_lumivane = { provider: p.id, model: m.id };
  // Providers that omit usage get a local estimate so clients always see token counts.
  const u = (j.usage || {}) as { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  if (!u.prompt_tokens && !u.completion_tokens) {
    const pt = estTokens(JSON.stringify(rest.messages || []) + textOf(rest.system));
    const ct = estTokens(String(j.choices?.[0]?.message?.content || ""));
    j.usage = { prompt_tokens: pt, completion_tokens: ct, total_tokens: pt + ct, estimated: true };
  } else if (!u.total_tokens) {
    u.total_tokens = (u.prompt_tokens || 0) + (u.completion_tokens || 0);
    j.usage = u;
  }
  return json(j, 200, headers);
}

async function messages(req: Request) {
  const b: J = await req.json();
  const name = String(b.model || "auto");
  const { ref } = await resolveModelName(name);
  const oa = anthropicToOpenAI(b);
  const stream = !!b.stream;
  const inTok = estTokens(JSON.stringify(oa.messages));
  const { res, p, m } = await routeFetch(ref, oa, stream, req.signal);
  log("info", "gateway", `messages → ${name} served by ${p.name} / ${m.id}${stream ? " (stream)" : ""}`);
  const headers = { "x-lumivane-provider": p.id, "x-lumivane-model": m.id };
  if (stream) {
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("json")) {
      const j = openAIToAnthropic((await res.json()) as J, name);
      return json(j, 200, headers);
    }
    return new Response(anthropicStream(res, name, inTok), { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", ...headers } });
  }
  return json(openAIToAnthropic((await res.json()) as J, name), 200, headers);
}

async function images(req: Request) {
  const b: J = await req.json();
  const pick = await pickMedia("image", b.model);
  if (!pick) return errJson(404, "No enabled image model. Enable an image-capable model in Providers.", "not_found_error");
  const [w, h] = String(b.size || "1024x1024").split("x").map((x) => parseInt(x) || 1024);
  const items = await generateImage({ providerId: pick.p.id, modelId: pick.modelId, prompt: b.prompt, n: b.n || 1, width: w, height: h, quality: b.quality });
  const data: { url?: string; b64_json?: string }[] = [];
  for (const it of items) {
    if (b.response_format === "url") {
      data.push({ url: `${new URL(req.url).origin}/api/media/file/${it.id}` });
      continue;
    }
    const file = it.file ? await readMedia(it.file) : null;
    data.push({ b64_json: file ? file.buf.toString("base64") : "" });
  }
  return json({ created: Math.floor(Date.now() / 1000), data, model: `${pick.p.id}/${pick.modelId}` });
}

async function videosCreate(req: Request) {
  const ct = req.headers.get("content-type") || "";
  let b: J = {};
  let image: string | undefined;
  if (ct.includes("multipart")) {
    const fd = await req.formData();
    fd.forEach((v, k) => {
      if (typeof v === "string") b[k] = v;
    });
    const f = fd.get("input_reference");
    if (f && typeof f !== "string") image = `data:${f.type || "image/png"};base64,${Buffer.from(await f.arrayBuffer()).toString("base64")}`;
  } else b = await req.json();
  const pick = await pickMedia("video", b.model);
  if (!pick) return errJson(404, "No enabled video model. Enable a video-capable model in Providers.", "not_found_error");
  const aspect = typeof b.size === "string" && b.size.includes("x") ? (() => { const [w, h] = b.size.split("x").map(Number); return w > h ? "16:9" : w < h ? "9:16" : "1:1"; })() : b.aspect_ratio;
  const item = await submitVideo({ providerId: pick.p.id, modelId: pick.modelId, prompt: b.prompt, seconds: Number(b.seconds || b.duration) || undefined, aspect, image });
  return json(videoShape(item));
}

const videoShape = (it: MediaItem) => ({ id: it.id, object: "video", model: `${it.providerId}/${it.modelId}`, status: it.status === "done" ? "completed" : it.status === "error" ? "failed" : it.status === "queued" ? "queued" : "in_progress", progress: it.progress || 0, created_at: Math.floor(it.createdAt / 1000), error: it.error ? { message: it.error } : null });

async function videoGet(id: string) {
  const it = await get<MediaItem>("media", id);
  if (!it) return errJson(404, "Video not found", "not_found_error");
  return json(videoShape(it));
}
async function videoContent(req: Request, id: string) {
  const it = await get<MediaItem>("media", id);
  if (!it?.file) return errJson(404, "Video not ready", "not_found_error");
  return serveMedia(it, req);
}

export { dataUrlToBuf };
