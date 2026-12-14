import { PRESET_PROVIDERS, PRESET_MCP, BUILTIN_SKILLS, RENAMED_BUILTIN_SKILLS, mkModel } from "./catalog";
import { AUTH_STYLES, authStyleOf, headersForStyle, normalizeApiKey, stylesFor, urlForStyle } from "./auth";
import type { AuthStyle } from "./auth";
import * as store from "./store";
import { log, errMsg } from "./logbuf";
import type { Chat, Combo, McpServer, ModelInfo, Provider, Skill, Target } from "./types";

let seeded: Promise<void> | null = null;
export function seedAll(): Promise<void> {
  if (!seeded) {
    seeded = (async () => {
      const have = new Set((await store.list<Provider>("providers")).map((p) => p.id));
      let i = 0;
      for (const p of PRESET_PROVIDERS) {
        if (!have.has(p.id)) await store.put("providers", p.id, { ...p, order: i });
        i++;
      }
      /* The models of a built-in provider are the baseline: a fetch may add
         models, it never removes the ones that ship with Lumivane. */
      for (const p of PRESET_PROVIDERS) {
        const cur = await store.get<Provider>("providers", p.id);
        if (!cur) continue;
        const missing = p.models.filter((m) => !cur.models.some((x) => x.id === m.id));
        if (!missing.length) continue;
        await store.put("providers", p.id, { ...cur, models: [...cur.models, ...missing] });
        log("info", "providers", `Restored ${missing.length} built-in model(s) of ${p.name}`);
      }
      const mcp = new Set((await store.list<McpServer>("mcp")).map((p) => p.id));
      for (const m of PRESET_MCP) if (!mcp.has(m.id)) await store.put("mcp", m.id, m);
      const sk = new Set((await store.list<Skill>("skills")).map((p) => p.id));
      for (const s of BUILTIN_SKILLS) {
        if (!sk.has(s.id)) await store.put("skills", s.id, { ...s, createdAt: Date.now() });
        else {
          // Keep built-in skill metadata in sync with the shipped catalog, but never overwrite
          // instructions the user has customised (their own skill stays theirs).
          const cur = (await store.list<Skill>("skills")).find((x) => x.id === s.id);
          if (cur && !cur.edited && cur.instructions !== s.instructions)
            await store.put("skills", s.id, { ...cur, instructions: s.instructions, title: s.title, description: s.description, category: s.category });
        }
      }
      await migrateSkills();
    })().catch((e) => {
      seeded = null;
      throw e;
    });
  }
  return seeded;
}

/* Built-in records that no longer ship are removed. A renamed one takes a user's customised
   instructions with it, so nothing they wrote is lost. Runs on every start; it is idempotent. */
async function retireUnknownBuiltins(): Promise<void> {
  const ids = new Set(BUILTIN_SKILLS.map((s) => s.id));
  for (const old of await store.list<Skill>("skills")) {
    if (old.source !== "builtin" || ids.has(old.id)) continue;
    const to = RENAMED_BUILTIN_SKILLS[old.id];
    await store.del("skills", old.id);
    if (to && old.edited) await store.put("skills", to, { ...old, id: to, name: to.slice(3), edited: true });
  }
}

/* Data fixes that must run exactly once per data directory. */
async function migrateSkills(): Promise<void> {
  await retireUnknownBuiltins();
  const key = "skills-caveman-renamed";
  const done = await store.get<Record<string, boolean>>("settings", "migrations");
  if (done?.[key]) return;
  // Chats that still had the retired built-in active follow the rename — unless the user has
  // already added a skill with the old name, which is theirs and stays active as it is.
  if (!(await store.list<Skill>("skills")).some((s) => s.name === "caveman")) {
    for (const ch of await store.list<Chat>("chats")) {
      if (!ch.activeSkills?.includes("caveman")) continue;
      await store.put("chats", ch.id, { ...ch, activeSkills: ch.activeSkills.map((n) => (n === "caveman" ? "blunt" : n)) });
    }
  }
  await store.put("settings", "migrations", { ...done, [key]: true });
}

export async function listProviders(): Promise<Provider[]> {
  await seedAll();
  const all = await store.list<Provider>("providers");
  return all.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || a.name.localeCompare(b.name));
}

export async function getProvider(id: string): Promise<Provider | null> {
  await seedAll();
  return store.get<Provider>("providers", id);
}

export async function saveProvider(p: Provider) {
  await store.put("providers", p.id, p);
  return p;
}

export function usable(p: Provider) {
  return p.enabled && (!p.requiresKey || !!p.apiKey);
}

export async function listCombos(): Promise<Combo[]> {
  const c = await store.list<Combo>("combos");
  return c.sort((a, b) => a.createdAt - b.createdAt);
}

export function refOf(t: Target) {
  return `${t.providerId}::${t.modelId}`;
}
export function parseRef(ref: string): Target | null {
  const i = ref.indexOf("::");
  if (i < 0) return null;
  return { providerId: ref.slice(0, i), modelId: ref.slice(i + 2) };
}

/* ───────────── HTTP helpers ───────────── */
export function resolveUrl(p: Provider, path: string) {
  if (/^https?:\/\//.test(path)) return path;
  const base = p.baseUrl.replace(/\/+$/, "");
  return base + (path.startsWith("/") || !path ? path : "/" + path);
}

export function authHeaders(p: Provider): Record<string, string> {
  return headersForStyle(p, authStyleOf(p));
}

export class UpstreamError extends Error {
  status: number;
  body: string;
  retryable: boolean;
  constructor(status: number, body: string, msg?: string) {
    super(msg || `HTTP ${status}: ${body.slice(0, 300)}`);
    this.status = status;
    this.body = body;
    this.retryable = status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
  }
}

/**
 * A readable one-liner for an answer of a provider. A gateway (Cloudflare,
 * nginx) often answers with a whole HTML page — that page says nothing to
 * the user, so it is replaced by what actually happened.
 */
export function describeUpstream(status: number, body: string): string {
  const b = String(body || "").trim();
  const isPage = /^\s*<(!doctype html|html)/i.test(b) || /<html[\s>]/i.test(b.slice(0, 400));
  if (isPage) {
    if (status === 502 || status === 503 || status === 504) return `HTTP ${status}: the gateway of the provider is not reachable (it answered with an error page). This is a temporary problem of the provider — it is tried again.`;
    if (status === 429) return "HTTP 429: the provider refused the request — too many requests (the limit of the free tier was reached).";
    if (status === 403) return "HTTP 403: the provider refused the request (the key may be blocked or the address is not allowed).";
    return `HTTP ${status}: the provider answered with an error page.`;
  }
  if (!b) return `HTTP ${status}`;
  if (b.length > 300) return `HTTP ${status}: ${b.slice(0, 300)}…`;
  return `HTTP ${status}: ${b}`;
}

export async function jsonFetch(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(new Error("timeout")), init.timeoutMs ?? 30000);
  try {
    const res = await fetch(url, { ...init, signal: ac.signal });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { res, text, json };
  } finally {
    clearTimeout(t);
  }
}

/* ───────────── Models ───────────── */
/** Read the model array out of the many shapes a provider may answer with. */
function modelArray(j: unknown): unknown[] {
  if (Array.isArray(j)) return j;
  if (j && typeof j === "object") {
    const o = j as Record<string, unknown>;
    for (const k of ["data", "models", "result", "items", "list"]) {
      if (Array.isArray(o[k])) return o[k] as unknown[];
    }
    // Ollama: { models: [{ name, model }] }
    if (o.models && typeof o.models === "object") return [];
  }
  return [];
}

export async function fetchModels(p: Provider, opts?: { onEndpoint?: (ep: string) => void; onAuthStyle?: (s: AuthStyle) => void }): Promise<ModelInfo[]> {
  const existing = new Map(p.models.map((m) => [m.id, m]));
  const out: ModelInfo[] = [];
  const push = (id: string, raw?: Record<string, unknown>, force?: Partial<ModelInfo>) => {
    if (!id || out.some((m) => m.id === id)) return;
    const prev = existing.get(id);
    const base = mkModel(id, raw);
    out.push({ ...base, ...(force || {}), ...(prev ? { enabled: prev.enabled, singleAttempt: prev.singleAttempt, tested: prev.tested, custom: prev.custom, contextWindow: prev.contextWindow ?? base.contextWindow, maxOutput: prev.maxOutput ?? base.maxOutput } : {}) });
  };
  // A provider without a models endpoint is probed on the two usual paths, so
  // "Fetch models" works for every provider and not only for the ones whose
  // endpoint happens to be configured.
  const candidates = p.endpoints.models ? [p.endpoints.models, "/models", "/v1/models"] : ["/models", "/v1/models"];
  let lastError: unknown = null;
  /* The error of an endpoint that exists but does not like the key — it is
     more useful than the "no such endpoint" of a path that does not exist. */
  let authError: UpstreamError | null = null;
  let fetched = false;
  /* The style of the authentication that worked — the provider is told about
     it, so every later request (chat, image, video) uses it as well. */
  let workingStyle: AuthStyle | null = null;
  const styles = stylesFor(p);
  const tried: string[] = [];
  for (const ep of candidates) {
    if (!ep) continue;
    for (const style of styles) {
      let ok = false;
      try {
        const { res, json, text } = await jsonFetch(urlForStyle(p, ep, style), { headers: headersForStyle(p, style), timeoutMs: 25000 });
        if (!res.ok) {
          lastError = new UpstreamError(res.status, text);
          if (res.status === 401 || res.status === 403) {
            // The provider did not like this way of sending the key — the next
            // style is tried before the whole fetch is given up.
            tried.push(style.label);
            authError = lastError as UpstreamError;
            continue;
          }
          break;
        }
        workingStyle = style;
        const arr = modelArray(json);
        for (const it of arr) {
          if (typeof it === "string") push(it);
          else if (it && typeof it === "object") {
            const o = it as Record<string, unknown>;
            const id = String(o.id || o.name || o.model || "");
            push(id, o);
          }
        }
        fetched = true;
        opts?.onEndpoint?.(ep);
        ok = true;
      } catch (e) {
        lastError = e;
      }
      if (ok) break;
    }
    if (fetched) break;
    // The endpoint exists and only the key was refused — another path would
    // only hide the reason.
    if (authError) break;
  }
  if (workingStyle) opts?.onAuthStyle?.(workingStyle);
  if (!fetched && (authError || lastError)) {
    const e = (authError || lastError) as UpstreamError;
    if (e instanceof UpstreamError && (e.status === 401 || e.status === 403)) {
      const how = tried.length ? ` Tried: ${tried.join(", ")}.` : "";
      throw new UpstreamError(e.status, e.body, `The API key of ${p.name} was rejected (HTTP ${e.status}).${how} Check the key — a key that was copied with "Bearer " in front of it or with quotes around it is rejected by every provider.`);
    }
    throw e;
  }
  if (p.id === "pollinations" || /(^|\.)pollinations\.ai/i.test(p.baseUrl)) {
    // The image models live in their own catalogue.
    try {
      const { json } = await jsonFetch("https://image.pollinations.ai/models", { timeoutMs: 15000 });
      if (Array.isArray(json)) for (const n of json) push(String(n), undefined, { kinds: ["image"], vision: false, reasoning: false, tools: false });
    } catch {
      /* optional */
    }
  }
  // The models that the provider did not answer with are KEPT — a fetch adds
  // models, it never removes them. Their settings (on/off, the result of the
  // capability test, a manual name) stay as they are.
  for (const m of p.models) {
    if (out.some((x) => x.id === m.id)) continue;
    out.push({ ...m });
  }
  if (!out.length) for (const m of p.models) out.push(m);
  const big = out.length > 60;
  for (const m of out) {
    if (!existing.has(m.id)) m.enabled = big ? /:free$/.test(m.id) || m.id === p.defaultModel : true;
  }
  return out;
}

/* ───────────── Capability test ───────────── */
const PNG_RED = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGP8z8CABzCNKgAAGQMBAJS0gXwAAAAASUVORK5CYII=";

export async function testChatModel(p: Provider, m: ModelInfo): Promise<ModelInfo> {
  const t0 = Date.now();
  const url = resolveUrl(p, p.endpoints.chat);
  const base = { ...(p.extraBody || {}), model: m.id };
  const post = (body: Record<string, unknown>, timeoutMs = 45000) => jsonFetch(url, { method: "POST", headers: authHeaders(p), body: JSON.stringify({ ...base, ...body }), timeoutMs });
  const res: NonNullable<ModelInfo["tested"]> = { at: Date.now() };
  try {
    const r = await post({ messages: [{ role: "user", content: "Reply with exactly the word: OK" }], max_tokens: 64 });
    res.latency = Date.now() - t0;
    if (!r.res.ok) throw new UpstreamError(r.res.status, r.text);
    const msg = ((r.json as Record<string, unknown>)?.choices as Array<Record<string, unknown>> | undefined)?.[0]?.message as Record<string, unknown> | undefined;
    res.chat = !!(msg && (msg.content || msg.reasoning_content || msg.reasoning || msg.tool_calls));
    if (msg && (msg.reasoning_content || msg.reasoning)) res.reasoning = true;
    if (!res.chat) res.error = "Empty response";
  } catch (e) {
    res.chat = false;
    res.error = errMsg(e).slice(0, 400);
    return { ...m, tested: res };
  }
  try {
    const r = await post({ stream: true, messages: [{ role: "user", content: "Say hi" }], max_tokens: 32 }, 45000);
    res.stream = r.res.ok && /data:/.test(r.text);
  } catch {
    res.stream = false;
  }
  try {
    const r = await post({
      messages: [{ role: "user", content: "What is the weather in Paris? You must call the get_weather tool." }],
      tools: [{ type: "function", function: { name: "get_weather", description: "Get weather", parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } } }],
      tool_choice: "auto",
      max_tokens: 128,
    });
    const msg = ((r.json as Record<string, unknown>)?.choices as Array<Record<string, unknown>> | undefined)?.[0]?.message as Record<string, unknown> | undefined;
    res.tools = r.res.ok && Array.isArray(msg?.tool_calls) && (msg!.tool_calls as unknown[]).length > 0;
  } catch {
    res.tools = false;
  }
  try {
    const r = await post({ messages: [{ role: "user", content: [{ type: "text", text: "What color is this image? One word." }, { type: "image_url", image_url: { url: PNG_RED } }] }], max_tokens: 32 });
    res.vision = r.res.ok;
  } catch {
    res.vision = false;
  }
  res.note = "Agent mode uses a text tool protocol, so it works even when native tool calling is unsupported.";
  return { ...m, tools: res.tools ?? m.tools, vision: res.vision ?? m.vision, reasoning: res.reasoning || m.reasoning, tested: res };
}

/* ───────────── Endpoint auto-detect ───────────── */
export async function detectEndpoints(p: Provider) {
  const findings: string[] = [];
  const ep = { ...p.endpoints };
  const base = p.baseUrl.replace(/\/+$/, "");
  const model = p.models.find((m) => m.kinds.includes("chat"))?.id || "test";
  /* The way the key is sent can differ from provider to provider — when the
     key is rejected, the next style is tried until one is accepted. */
  const styles = stylesFor(p);
  let style = styles[0];
  let styleTried = 0;
  const probe = async (path: string, method: "GET" | "POST", body?: unknown) => {
    for (const s of styles.slice(styleTried)) {
      try {
        const r = await jsonFetch(urlForStyle(p, path, s), { method, headers: headersForStyle(p, s), body: body ? JSON.stringify(body) : undefined, timeoutMs: 15000 });
        if ((r.res.status === 401 || r.res.status === 403) && s !== styles[styles.length - 1]) {
          styleTried++;
          continue;
        }
        if (s !== styles[0]) {
          style = s;
          findings.push(`authentication: ${s.label} ✓`);
        }
        return r;
      } catch {
        return null;
      }
    }
    return null;
  };
  for (const path of ["/models", "/v1/models"]) {
    const r = await probe(path, "GET");
    if (r?.res.ok && r.json) {
      ep.models = path;
      findings.push(`models: ${path} ✓`);
      break;
    }
  }
  /* The chat path differs from provider to provider — the usual ones are
     tried until one of them answers. */
  for (const path of ["/chat/completions", "/v1/chat/completions", "/api/chat/completions", "/api/v1/chat/completions", "/openai", "/v1/openai", "/chat", "/api/chat"]) {
    const r = await probe(path, "POST", { model, messages: [{ role: "user", content: "hi" }], max_tokens: 1 });
    if (r && r.res.status !== 404 && r.res.status !== 405) {
      ep.chat = path;
      findings.push(`chat: ${path} ✓ (HTTP ${r.res.status})`);
      break;
    }
  }
  for (const path of ["/images/generations", "/v1/images/generations"]) {
    const r = await probe(path, "POST", { model, prompt: "x", n: 1 });
    if (r && r.res.status !== 404 && r.res.status !== 405) {
      ep.image = path;
      ep.imageEdit = path.replace("generations", "edits");
      findings.push(`image: ${path} ✓ (HTTP ${r.res.status})`);
      break;
    }
  }
  for (const path of ["/videos", "/v1/videos", "/video/generations", "/videos/generations"]) {
    const r = await probe(path, "POST", { model, prompt: "x" });
    if (r && r.res.status !== 404 && r.res.status !== 405) {
      ep.video = path;
      ep.videoStatus = path + "/{id}";
      findings.push(`video: ${path} ✓ (HTTP ${r.res.status})`);
      break;
    }
  }
  if (!findings.length) findings.push("No endpoints responded. Check the base URL / API key.");
  log("info", "providers", `Endpoint detection for ${p.name}`, findings.join("\n"));
  return { endpoints: ep, findings };
}
