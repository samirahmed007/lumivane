import { authHeaders, describeUpstream, getProvider, listCombos, listProviders, refOf, parseRef, resolveUrl, UpstreamError, usable } from "./providers";
import { authStyleOf, urlForStyle } from "./auth";
import { getSettings } from "./store";
import { log, errMsg } from "./logbuf";
import type { ModelInfo, Provider, Settings } from "./types";

export interface Resolved {
  p: Provider;
  m: ModelInfo;
}

export function estTokens(s: string) {
  return Math.ceil(s.length / 3.3);
}

/** Resolve a model reference into an ordered list of provider/model targets. */
export async function resolveRef(ref: string, kind: "chat" | "image" | "video" = "chat", strict = false): Promise<Resolved[]> {
  const providers = await listProviders();
  const byId = new Map(providers.map((p) => [p.id, p]));
  const settings = await getSettings();
  const out: Resolved[] = [];
  const add = (providerId: string, modelId: string, force = false) => {
    const p = byId.get(providerId);
    if (!p) return;
    if (!force && !usable(p)) return;
    const m = p.models.find((x) => x.id === modelId);
    if (!m) return;
    if (!force && !m.enabled) return;
    if (!out.some((o) => o.p.id === p.id && o.m.id === m.id)) out.push({ p, m });
  };
  if (ref.startsWith("combo::")) {
    const name = ref.slice(7).toLowerCase();
    const combo = (await listCombos()).find((c) => c.name.toLowerCase() === name && c.enabled);
    if (combo) for (const t of combo.targets) add(t.providerId, t.modelId);
  } else if (ref === "auto" || !ref) {
    for (const t of settings.chain) add(t.providerId, t.modelId);
    if (!out.length) {
      for (const p of providers) {
        if (!usable(p)) continue;
        const pick = p.models.find((m) => m.enabled && m.id === p.defaultModel && m.kinds.includes(kind)) || p.models.find((m) => m.enabled && m.kinds.includes(kind));
        if (pick) add(p.id, pick.id);
      }
    }
  } else {
    const t = parseRef(ref);
    if (t) {
      add(t.providerId, t.modelId, strict);
      if (!out.length && strict) {
        const p = byId.get(t.providerId);
        if (p) out.push({ p, m: p.models.find((x) => x.id === t.modelId) || { id: t.modelId, kinds: [kind], enabled: true } });
      }
    }
  }
  return out.filter((o) => o.m.kinds.includes(kind) || kind === "chat" ? true : o.m.kinds.includes(kind));
}

/** Gateway-style model name resolution (combo name, auto, provider/model, bare model id). */
export async function resolveModelName(name: string): Promise<{ ref: string; known: boolean }> {
  const settings = await getSettings();
  if (!name || name === "auto") return { ref: "auto", known: true };
  const combos = await listCombos();
  const c = combos.find((x) => x.enabled && x.name.toLowerCase() === name.toLowerCase());
  if (c) return { ref: "combo::" + c.name, known: true };
  const providers = await listProviders();
  const sep = name.includes("::") ? "::" : "/";
  const i = name.indexOf(sep);
  if (i > 0) {
    const p = providers.find((x) => x.id === name.slice(0, i));
    if (p && p.models.some((m) => m.id === name.slice(i + sep.length))) return { ref: refOf({ providerId: p.id, modelId: name.slice(i + sep.length) }), known: true };
  }
  for (const p of providers) {
    if (!usable(p)) continue;
    const m = p.models.find((x) => x.id === name && x.enabled);
    if (m) return { ref: refOf({ providerId: p.id, modelId: m.id }), known: true };
  }
  return { ref: settings.defaultRef || "auto", known: false };
}

function attemptsFor(r: Resolved, settings: Settings) {
  if (r.m.singleAttempt || r.p.singleAttempt) return 1;
  return 1 + Math.max(0, settings.retries);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Raw upstream fetch for one target. */
export async function fetchUpstream(r: Resolved, body: Record<string, unknown>, stream: boolean, signal?: AbortSignal, connectMs = 90000): Promise<Response> {
  const url = urlForStyle(r.p, r.p.endpoints.chat, authStyleOf(r.p));
  const payload: Record<string, unknown> = { ...(r.p.extraBody || {}), ...body, model: r.m.id, stream };
  const doFetch = async (pl: Record<string, unknown>) => {
    // The timeout only guards the answer headers; the body may stream for
    // minutes. The caller's signal stays connected to the body, so stopping
    // a run really stops the stream.
    const timeout = new AbortController();
    const t = setTimeout(() => timeout.abort(new Error(`No response headers within ${connectMs / 1000}s`)), connectMs);
    const sig = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal;
    try {
      const res = await fetch(url, { method: "POST", headers: { ...authHeaders(r.p), accept: stream ? "text/event-stream" : "application/json" }, body: JSON.stringify(pl), signal: sig });
      clearTimeout(t);
      return res;
    } catch (e) {
      clearTimeout(t);
      if (signal?.aborted) throw e;
      throw new UpstreamError(0, errMsg(e), `Network error: ${errMsg(e)}`);
    }
  };
  let res = await doFetch(payload);
  if (!res.ok) {
    let text = await res.text().catch(() => "");
    if (res.status === 400 && /max_tokens|max_completion_tokens|maximum context|context length|too large/i.test(text) && ("max_tokens" in payload || "max_completion_tokens" in payload)) {
      const pl = { ...payload };
      delete pl.max_tokens;
      delete pl.max_completion_tokens;
      res = await doFetch(pl);
      if (res.ok) return res;
      text = await res.text().catch(() => "");
    }
    throw new UpstreamError(res.status, text);
  }
  return res;
}

/** Gateway helper: tries every target (with retries) until one answers. Returns upstream Response. */
export async function routeFetch(ref: string, body: Record<string, unknown>, stream: boolean, signal?: AbortSignal) {
  const settings = await getSettings();
  const targets = await resolveRef(ref);
  if (!targets.length) throw new UpstreamError(503, "", `No enabled model available for '${ref}'. Enable providers/models or configure the fallback chain.`);
  const fails: string[] = [];
  for (const r of targets) {
    const n = attemptsFor(r, settings);
    for (let a = 0; a < n; a++) {
      try {
        const res = await fetchUpstream(r, body, stream, signal);
        return { res, ...r };
      } catch (e) {
        if (signal?.aborted) throw e;
        const ue = e as UpstreamError;
        fails.push(`${r.p.name} / ${r.m.id}: ${errMsg(e).slice(0, 220)}`);
        log("warn", "router", `Attempt failed → ${r.p.name} / ${r.m.id}`, errMsg(e));
        if (!(ue instanceof UpstreamError) || !ue.retryable) break;
        await sleep(600 * (a + 1));
      }
    }
  }
  throw new UpstreamError(502, fails.join("\n"), `All targets failed:\n${fails.join("\n")}`);
}

/* ───────────── Streaming client ───────────── */
export type LlmEv =
  | { k: "route"; p: Provider; m: ModelInfo }
  | { k: "text"; d: string }
  | { k: "reasoning"; d: string }
  | { k: "tool_calls"; calls: { id?: string; name: string; args: string }[] }
  | { k: "finish"; reason: string; usage?: { prompt?: number; completion?: number } };

export class StreamBroken extends Error {
  constructor(m: string) {
    super(m);
  }
}

async function* sseLines(res: Response, idleMs: number, ac: AbortController): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ac.abort(new Error(`Stream idle for ${idleMs / 1000}s (no data from provider)`)), idleMs);
  };
  try {
    arm();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      arm();
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, "");
        buf = buf.slice(i + 1);
        if (line.startsWith("data:")) yield line.slice(5).trim();
      }
    }
    if (buf.startsWith("data:")) yield buf.slice(5).trim();
  } finally {
    clearTimeout(timer);
    try {
      reader.releaseLock();
    } catch {
      /* ignore */
    }
  }
}

export interface ChatReq {
  messages: { role: string; content: unknown; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[]; tool_call_id?: string; name?: string }[];
  temperature?: number;
  max_tokens?: number;
  tools?: unknown[];
  signal?: AbortSignal;
  reasoning_effort?: string;
  /** Called when the provider refused the tools — the caller switches to its own tool protocol. */
  onToolsUnsupported?: () => void;
}

/** Does this error mean "this provider does not accept tools"? */
function toolsUnsupported(e: unknown): boolean {
  if (!(e instanceof UpstreamError)) return false;
  if (e.status !== 400 && e.status !== 404 && e.status !== 422) return false;
  return /tool|function|tools are not|not support/i.test(e.body || "") && /support|not allowed|invalid|unknown|unrecognized|not permitted|unsupported|must be/i.test(e.body || "");
}

/** Stream a chat completion through the target chain. Only falls back before the first output event. */
export async function* streamChat(ref: string, req: ChatReq): AsyncGenerator<LlmEv> {
  const settings = await getSettings();
  const targets = await resolveRef(ref, "chat", true);
  if (!targets.length) throw new Error(`No enabled model available for '${ref}'. Enable a provider/model in Providers, or set a default.`);
  const fails: string[] = [];
  const idleMs = Math.max(20, settings.idleTimeoutSec) * 1000;
  // Some providers reject a request that carries "tools". The agent then falls
  // back to its own text protocol, so the run continues instead of failing.
  let tools = req.tools;
  let droppedTools = false;
  for (const r of targets) {
    const n = attemptsFor(r, settings);
    let attempt = 0;
    let gatewayTries = 0;
    while (attempt < n) {
      if (req.signal?.aborted) throw new Error("aborted");
      let emitted = false;
      const ac = new AbortController();
      const onAbort = () => ac.abort(req.signal?.reason);
      req.signal?.addEventListener("abort", onAbort);
      try {
        const body: Record<string, unknown> = { messages: req.messages };
        if (req.temperature != null) body.temperature = req.temperature;
        if (req.max_tokens) body.max_tokens = req.max_tokens;
        if (tools) body.tools = tools;
        if (req.reasoning_effort) body.reasoning_effort = req.reasoning_effort;
        const res = await fetchUpstream(r, body, true, ac.signal);
        yield { k: "route", p: r.p, m: r.m };
        const ct = res.headers.get("content-type") || "";
        if (!ct.includes("event-stream") && ct.includes("json")) {
          const j = (await res.json()) as Record<string, any>;
          const ch = j.choices?.[0];
          const msg = ch?.message || {};
          if (msg.reasoning_content || msg.reasoning) yield { k: "reasoning", d: String(msg.reasoning_content || msg.reasoning) };
          if (msg.content) yield { k: "text", d: String(msg.content) };
          if (msg.tool_calls?.length) yield { k: "tool_calls", calls: msg.tool_calls.map((c: any) => ({ id: c.id, name: c.function?.name, args: c.function?.arguments || "{}" })) };
          yield { k: "finish", reason: ch?.finish_reason || "stop", usage: { prompt: j.usage?.prompt_tokens, completion: j.usage?.completion_tokens } };
          return;
        }
        const toolAcc = new Map<number, { id?: string; name: string; args: string }>();
        let finish = "";
        let usage: { prompt?: number; completion?: number } | undefined;
        for await (const data of sseLines(res, idleMs, ac)) {
          if (!data || data === "[DONE]") continue;
          let j: Record<string, any>;
          try {
            j = JSON.parse(data);
          } catch {
            continue;
          }
          if (j.error) throw new UpstreamError(500, JSON.stringify(j.error), `Provider stream error: ${j.error.message || JSON.stringify(j.error)}`);
          if (j.usage) usage = { prompt: j.usage.prompt_tokens, completion: j.usage.completion_tokens };
          const ch = j.choices?.[0];
          if (!ch) continue;
          const d = ch.delta || {};
          const rs = d.reasoning_content ?? d.reasoning;
          if (typeof rs === "string" && rs) {
            emitted = true;
            yield { k: "reasoning", d: rs };
          }
          if (typeof d.content === "string" && d.content) {
            emitted = true;
            yield { k: "text", d: d.content };
          } else if (Array.isArray(d.content)) {
            for (const c of d.content) if (c?.text) {
              emitted = true;
              yield { k: "text", d: c.text };
            }
          }
          if (Array.isArray(d.tool_calls)) {
            emitted = true;
            for (const tc of d.tool_calls) {
              const idx = tc.index ?? 0;
              const cur = toolAcc.get(idx) || { id: tc.id, name: "", args: "" };
              if (tc.id) cur.id = tc.id;
              if (tc.function?.name) cur.name += tc.function.name;
              if (tc.function?.arguments) cur.args += tc.function.arguments;
              toolAcc.set(idx, cur);
            }
          }
          if (ch.finish_reason) finish = ch.finish_reason;
        }
        if (toolAcc.size) yield { k: "tool_calls", calls: [...toolAcc.values()] };
        if (!finish && !emitted) throw new UpstreamError(502, "", "Provider returned an empty stream");
        yield { k: "finish", reason: finish || "stop", usage };
        return;
      } catch (e) {
        if (req.signal?.aborted) throw new Error("aborted");
        // The provider does not know the "tools" field → run without it.
        if (tools && !droppedTools && !emitted && toolsUnsupported(e)) {
          droppedTools = true;
          tools = undefined;
          req.onToolsUnsupported?.();
          log("info", "router", `${r.p.name} does not accept native tool calls — using the text tool protocol instead`);
          continue;
        }
        const msg = errMsg(e);
        if (emitted) throw new StreamBroken(`${r.p.name}/${r.m.id}: ${msg}`);
        fails.push(`${r.p.name} / ${r.m.id}: ${e instanceof UpstreamError ? describeUpstream(e.status, e.body) : msg.slice(0, 260)}`);
        log("warn", "router", `Attempt ${attempt + 1}/${n} failed → ${r.p.name} / ${r.m.id}`, msg);
        const retryable = !(e instanceof UpstreamError) || e.retryable;
        attempt++;
        if (!retryable) break;
        /* A gateway error (502/503/504) is nearly always temporary — it is
           tried a third time even when the user allows only one retry. */
        const gateway = e instanceof UpstreamError && (e.status === 502 || e.status === 503 || e.status === 504);
        if (gateway && attempt >= n) {
          if (gatewayTries >= 2) break;
          gatewayTries++;
          attempt--;
          await sleep(1200 * gatewayTries);
          continue;
        }
        await sleep(700 * attempt);
      } finally {
        req.signal?.removeEventListener("abort", onAbort);
      }
    }
  }
  throw new Error(`All models failed:\n${fails.join("\n")}`);
}

export async function completeChat(ref: string, req: ChatReq) {
  let text = "";
  let route: Resolved | undefined;
  for await (const ev of streamChat(ref, req)) {
    if (ev.k === "text") text += ev.d;
    else if (ev.k === "route") route = { p: ev.p, m: ev.m };
  }
  return { text, route };
}

export { getProvider };
