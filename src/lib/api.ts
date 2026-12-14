import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import * as store from "./store";
import { clearLogs, errMsg, log, logsSince } from "./logbuf";
import { detectEndpoints, fetchModels, getProvider, listCombos, listProviders, saveProvider, testChatModel, usable } from "./providers";
import { normalizeApiKey } from "./auth";
import type { AuthStyle } from "./auth";
import { completeChat } from "./llm";
import { connect, disconnect, listMcp, mcpStatus, testServer } from "./mcp";
import { cleanName, importSkillsFromUrl, listSkills, nameTaken } from "./skills";
import { activeRunForChat, approveTool, getRun, startRun, stopRun, subscribe } from "./runner";
import * as ws from "./workspace";
import { NO_MACHINE } from "./workspace";
import * as published from "./published";
import * as bridge from "./bridge";
import { deleteMedia, generateImage, listMedia, submitImageBatch, submitVideo, testImageModel } from "./media";
import { readMedia, serveMedia, isServerless, mediaDriver, mediaDownloadName } from "./blob";
import { ensureDirs, mimeOf, PUBLISH_DIR, serveFile, WORKSPACE_ROOT, DATA_DIR } from "./paths";
import { APP_AUTHOR, APP_NAME, APP_TAGLINE, APP_VERSION, CHANGELOG } from "./version";
import type { ApiKey, Chat, Combo, McpServer, MediaItem, Msg, Part, Provider, Settings, Skill } from "./types";

interface Ctx {
  req: Request;
  url: URL;
  p: Record<string, string>;
  body: () => Promise<any>;
}
type H = (c: Ctx) => Promise<unknown> | unknown;
interface Route {
  m: string;
  re: RegExp;
  keys: string[];
  h: H;
}
const routes: Route[] = [];
function on(m: string, pattern: string, h: H) {
  const keys: string[] = [];
  const src = pattern.replace(/\/\*$/, "/(.*)").replace(/:(\w+)/g, (_, k) => {
    keys.push(k);
    return "([^/]+)";
  });
  if (pattern.endsWith("/*")) keys.push("rest");
  routes.push({ m, re: new RegExp("^" + src + "$"), keys, h });
}
const J = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
class HttpError extends Error {
  constructor(public status: number, m: string) {
    super(m);
  }
}
const bad = (m: string, s = 400) => new HttpError(s, m);

export async function dispatch(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const pathname = url.pathname.replace(/^\/api/, "") || "/";
  // The file browser lists the folders of a machine. A serverless deployment has
  // no disk of its own, so it asks the connected machine instead; without one it
  // refuses with a clear message.
  if (isServerless() && /^\/fs(\/|$)/.test(pathname) && !(await bridgeMachine())) {
    return J({ error: NO_MACHINE }, 501);
  }
  for (const r of routes) {
    if (r.m !== req.method) continue;
    const m = r.re.exec(pathname);
    if (!m) continue;
    const p: Record<string, string> = {};
    r.keys.forEach((k, i) => (p[k] = decodeURIComponent(m[i + 1] || "")));
    let cache: any;
    try {
      const out = await r.h({ req, url, p, body: async () => (cache ??= await req.json().catch(() => ({}))) });
      return out instanceof Response ? out : J(out ?? { ok: true });
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status >= 500) log("error", "api", `${req.method} ${pathname} failed`, e instanceof Error ? e.stack || e.message : String(e));
      return J({ error: errMsg(e) }, status);
    }
  }
  return J({ error: `No route ${req.method} ${pathname}` }, 404);
}

/* ═════════ Overview / settings / about ═════════ */
on("GET", "/overview", async () => {
  const [providers, combos, keys, chats, media, mcp, projects, settings] = await Promise.all([listProviders(), listCombos(), store.list<ApiKey>("apikeys"), store.list<Chat>("chats"), store.list<MediaItem>("media"), mcpStatus(), ws.listProjects(), store.getSettings()]);
  const enabled = providers.filter(usable);
  const models = { chat: 0, image: 0, video: 0, total: 0 };
  for (const p of enabled) for (const m of p.models) if (m.enabled) {
    models.total++;
    if (m.kinds.includes("chat")) models.chat++;
    if (m.kinds.includes("image")) models.image++;
    if (m.kinds.includes("video")) models.video++;
  }
  return {
    providers: { total: providers.length, enabled: enabled.length, freeNoKey: providers.filter((p) => p.category === "free-nokey" && p.enabled).length, needKey: providers.filter((p) => p.enabled && p.requiresKey && !p.apiKey).length },
    models, combos: combos.length, keys: keys.length, chats: chats.length, media: media.length, projects: projects.length,
    mcp: { total: mcp.length, connected: mcp.filter((m) => m.connection.connected).length, enabled: mcp.filter((m) => m.server.enabled).length },
    chain: settings.chain.length, defaultRef: settings.defaultRef,
    recentChats: chats.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5).map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt })),
    recentMedia: media.sort((a, b) => b.createdAt - a.createdAt).slice(0, 6).map((m) => ({ id: m.id, kind: m.kind, status: m.status, prompt: m.prompt })),
    version: APP_VERSION,
  };
});
on("GET", "/settings", () => store.getSettings());
on("PUT", "/settings", async (c) => store.saveSettings((await c.body()) as Partial<Settings>));
on("GET", "/about", async () => {
  let deps: Record<string, string> = {};
  try {
    const pk = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    deps = { ...pk.dependencies };
  } catch { /* ignore */ }
  const storage = await store.ping();
  const db = storage.ok ? `ok (${storage.backend})` : storage.error || "unavailable";
  return {
    name: APP_NAME, tagline: APP_TAGLINE, version: APP_VERSION, author: APP_AUTHOR, changelog: CHANGELOG,
    runtime: { node: process.version, platform: `${process.platform} ${os.release()} (${process.arch})`, uptimeSec: Math.round(process.uptime()), memoryMB: Math.round(process.memoryUsage().rss / 1e6), cpus: os.cpus().length, db },
    paths: { workspace: WORKSPACE_ROOT, data: DATA_DIR }, deps,
    capabilities: capabilities(),
  };
});

/** What this installation can do — the cloud build has no local file system. */
function capabilities() {
  const cloud = isServerless();
  const store = mediaDriver();
  return {
    media: store,
    // The workspace exists everywhere: on a server it is a folder on the disk,
    // in the cloud the files live in the media store and the commands run in
    // the container.
    workspace: !cloud || store === "blob" || !!process.env.LUMIVANE_CLOUD_WORKSPACE,
    files: !cloud || store === "blob" || !!process.env.LUMIVANE_CLOUD_WORKSPACE,
    localFiles: !cloud,
    commands: true,
    serverless: cloud,
  };
}
on("GET", "/capabilities", () => capabilities());

/* ═════════ Providers & models ═════════ */
on("GET", "/providers", () => listProviders());
on("POST", "/providers", async (c) => {
  const b = (await c.body()) as Partial<Provider>;
  const name = String(b.name || "").trim();
  const baseUrl = String(b.baseUrl || "").trim().replace(/\/+$/, "");
  if (!name) throw bad("A name is required");
  if (!baseUrl) throw bad("A base URL is required");
  if (!/^https?:\/\//i.test(baseUrl)) throw bad("The base URL must start with http:// or https://");
  const all = await listProviders();
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20) || "provider";
  const id = `c-${slug}-${store.uid().slice(0, 4)}`;
  const p: Provider = {
    id,
    name,
    description: b.description,
    baseUrl,
    apiKey: typeof b.apiKey === "string" ? normalizeApiKey(b.apiKey) || undefined : undefined,
    requiresKey: b.requiresKey ?? !!b.apiKey,
    enabled: b.enabled ?? true,
    category: "custom",
    headers: b.headers,
    authHeader: b.authHeader,
    authPrefix: b.authPrefix,
    extraBody: b.extraBody,
    endpoints: { chat: "/chat/completions", models: "/models", ...(b.endpoints || {}) },
    imageKind: b.imageKind,
    videoKind: b.videoKind,
    modelsKind: b.modelsKind,
    models: [],
    order: all.length + 1,
    defaultModel: b.defaultModel,
    docsUrl: b.docsUrl,
    notes: b.notes,
  };
  await saveProvider(p);
  log("info", "providers", `Custom provider created: ${p.name} (${p.baseUrl})`);
  return p;
});
on("PUT", "/providers/bulk", async (c) => {
  const { ids, enabled } = (await c.body()) as { ids: string[]; enabled: boolean };
  for (const id of ids) {
    const p = await getProvider(id);
    if (p) await saveProvider({ ...p, enabled });
  }
  return { ok: true };
});
on("GET", "/providers/:id", async (c) => (await getProvider(c.p.id)) ?? J({ error: "not found" }, 404));
on("PUT", "/providers/:id", async (c) => {
  const cur = await getProvider(c.p.id);
  if (!cur) throw bad("not found", 404);
  const b = (await c.body()) as Partial<Provider>;
  const { models: _m, id: _i, builtin: _b, category: _c, ...rest } = b;
  void _m; void _i; void _b; void _c;
  // A field-level patch: everything the request does not mention stays exactly
  // as it is. Nothing of the stored configuration is lost by accident.
  const next: Provider = { ...cur };
  for (const [k, v] of Object.entries(rest)) {
    if (v === undefined) continue;
    (next as unknown as Record<string, unknown>)[k] = v;
  }
  // The API key is special: an empty value removes the stored key on purpose.
  // A key that was copied with "Bearer " in front of it or with quotes around
  // it is cleaned — such a key is rejected by every provider.
  if (typeof b.apiKey === "string") {
    const key = normalizeApiKey(b.apiKey);
    next.apiKey = key || undefined;
  }
  // Optional text fields: an empty value clears them.
  for (const k of ["description", "authHeader", "authPrefix", "authQuery", "imageKind", "videoKind", "modelsKind", "docsUrl", "notes", "defaultModel"] as const) {
    if (typeof b[k] === "string" && !(b[k] as string).trim()) (next as unknown as Record<string, unknown>)[k] = undefined;
  }
  if (b.endpoints) {
    const merged: Record<string, string> = { ...cur.endpoints } as Record<string, string>;
    for (const [k, v] of Object.entries(b.endpoints)) {
      if (v === undefined || v === null) continue;
      if (typeof v === "string" && !v.trim()) delete merged[k];
      else merged[k] = v as string;
    }
    next.endpoints = merged as Provider["endpoints"];
  }
  if (next.baseUrl) next.baseUrl = next.baseUrl.replace(/\/+$/, "");
  return saveProvider(next);
});
on("DELETE", "/providers/:id", async (c) => {
  const cur = await getProvider(c.p.id);
  if (cur?.builtin) throw bad("Built-in providers can be disabled but not deleted");
  await store.del("providers", c.p.id);
});
on("POST", "/providers/:id/fetch-models", async (c) => {
  const p = await getProvider(c.p.id);
  if (!p) throw bad("not found", 404);
  try {
    let used = "";
    const found: { style: AuthStyle | null } = { style: null };
    const models = await fetchModels(p, { onEndpoint: (ep) => (used = ep), onAuthStyle: (s) => (found.style = s) });
    const next: Provider = { ...p, models, modelsFetchedAt: Date.now() };
    if (used && !p.endpoints.models) next.endpoints = { ...p.endpoints, models: used };
    // The authentication that worked is kept, so the chat, the image and the
    // video requests use the same way of sending the key.
    const style = found.style;
    if (style && !p.authHeader && !p.authQuery) {
      if (style.header) {
        next.authHeader = style.header;
        next.authPrefix = style.prefix;
      } else if (style.query) {
        next.authQuery = style.query;
      }
    }
    await saveProvider(next);
    log("info", "providers", `Fetched ${models.length} models from ${p.name}${style && style.label !== "Authorization: Bearer" ? ` (authentication: ${style.label})` : ""}`);
    return next;
  } catch (e) {
    log("error", "providers", `Model fetch failed for ${p.name}`, `${errMsg(e)}\nURL: ${p.baseUrl}${p.endpoints.models}\nCheck the base URL, models endpoint and API key.`);
    throw bad(`Model fetch failed: ${errMsg(e)}`, 502);
  }
});
on("POST", "/providers/:id/detect", async (c) => {
  const p = await getProvider(c.p.id);
  if (!p) throw bad("not found", 404);
  const r = await detectEndpoints(p);
  await saveProvider({ ...p, endpoints: r.endpoints });
  return r;
});
on("POST", "/providers/:id/models", async (c) => {
  const p = await getProvider(c.p.id);
  if (!p) throw bad("not found", 404);
  const b = (await c.body()) as { id: string; kinds?: string[] };
  if (!b.id) throw bad("id required");
  const { mkModel } = await import("./catalog");
  const m = mkModel(b.id);
  if (b.kinds?.length) m.kinds = b.kinds as typeof m.kinds;
  m.custom = true;
  p.models = [m, ...p.models.filter((x) => x.id !== b.id)];
  return saveProvider(p);
});
on("PUT", "/providers/:id/models", async (c) => {
  const p = await getProvider(c.p.id);
  if (!p) throw bad("not found", 404);
  const b = (await c.body()) as { id: string; patch: Record<string, unknown> };
  p.models = p.models.map((m) => (m.id === b.id ? { ...m, ...b.patch } : m));
  return saveProvider(p);
});
on("POST", "/providers/:id/models-bulk", async (c) => {
  const p = await getProvider(c.p.id);
  if (!p) throw bad("not found", 404);
  const b = (await c.body()) as { ids?: string[]; action: string; kind?: string };
  const set = b.ids?.length ? new Set(b.ids) : null;
  p.models = p.models.map((m) => {
    if (set && !set.has(m.id)) return m;
    if (b.kind && !m.kinds.includes(b.kind as never)) return m;
    if (b.action === "enable") return { ...m, enabled: true };
    if (b.action === "disable") return { ...m, enabled: false };
    if (b.action === "single-on") return { ...m, singleAttempt: true };
    if (b.action === "single-off") return { ...m, singleAttempt: false };
    if (b.action === "delete") return null as never;
    return m;
  }).filter(Boolean);
  return saveProvider(p);
});
on("POST", "/providers/:id/test-model", async (c) => {
  const p = await getProvider(c.p.id);
  if (!p) throw bad("not found", 404);
  const { modelId } = (await c.body()) as { modelId: string };
  const m = p.models.find((x) => x.id === modelId);
  if (!m) throw bad("model not found", 404);
  let next = m;
  if (m.kinds.includes("image")) next = { ...m, tested: await testImageModel(p, m.id) };
  else if (m.kinds.includes("video")) next = { ...m, tested: { at: Date.now(), note: "Video models are asynchronous and billed per clip — not auto-tested. Submit a short clip from Media Studio to verify.", chat: undefined } };
  else if (m.kinds.includes("chat")) next = await testChatModel(p, m);
  else next = { ...m, tested: { at: Date.now(), note: "No automated test for this model type." } };
  p.models = p.models.map((x) => (x.id === m.id ? next : x));
  await saveProvider(p);
  if (next.tested?.error) log("warn", "providers", `Capability test failed: ${p.name} / ${m.id}`, next.tested.error);
  else log("info", "providers", `Capability test: ${p.name} / ${m.id} → chat ${next.tested?.chat ? "✓" : "—"} stream ${next.tested?.stream ? "✓" : "—"} tools ${next.tested?.tools ? "✓" : "—"} vision ${next.tested?.vision ? "✓" : "—"}`);
  return next;
});
on("GET", "/models", async (c) => {
  const kind = c.url.searchParams.get("kind") || "chat";
  const settings = await store.getSettings();
  const providers = await listProviders();
  const combos = await listCombos();
  const items: Record<string, unknown>[] = [];
  for (const p of providers) {
    if (!usable(p)) continue;
    for (const m of p.models) if (m.enabled && m.kinds.includes(kind as never)) items.push({ ref: `${p.id}::${m.id}`, providerId: p.id, providerName: p.name, category: p.category, modelId: m.id, name: m.name || m.id, vision: m.vision, reasoning: m.reasoning, tools: m.tools, isDefault: p.defaultModel === m.id });
  }
  return { items, combos: kind === "chat" ? combos.filter((x) => x.enabled).map((x) => ({ ref: "combo::" + x.name, name: x.name, count: x.targets.length })) : [], defaultRef: settings.defaultRef, lastRef: settings.lastRef };
});

/* ═════════ Combos / chain / keys ═════════ */
on("GET", "/combos", () => listCombos());
on("POST", "/combos", async (c) => {
  const b = (await c.body()) as Partial<Combo>;
  const name = (b.name || "").trim();
  if (!/^[A-Za-z0-9._:-]{2,64}$/.test(name)) throw bad("Model ID may only contain letters, digits, . _ : - (2–64 chars)");
  if ((await listCombos()).some((x) => x.name.toLowerCase() === name.toLowerCase())) throw bad("A combo with this model ID already exists", 409);
  const combo: Combo = { id: store.uid("cmb_"), name, description: b.description, targets: b.targets || [], enabled: b.enabled ?? true, createdAt: Date.now() };
  return store.put("combos", combo.id, combo);
});
on("PUT", "/combos/:id", async (c) => {
  const cur = await store.get<Combo>("combos", c.p.id);
  if (!cur) throw bad("not found", 404);
  const b = (await c.body()) as Partial<Combo>;
  if (b.name && b.name !== cur.name) {
    if (!/^[A-Za-z0-9._:-]{2,64}$/.test(b.name)) throw bad("Invalid model ID");
    if ((await listCombos()).some((x) => x.id !== cur.id && x.name.toLowerCase() === b.name!.toLowerCase())) throw bad("Model ID already exists", 409);
  }
  return store.put("combos", cur.id, { ...cur, ...b, id: cur.id });
});
on("DELETE", "/combos/:id", async (c) => store.del("combos", c.p.id));
on("GET", "/keys", async () => (await store.list<ApiKey>("apikeys")).sort((a, b) => b.createdAt - a.createdAt));
on("POST", "/keys", async (c) => {
  const b = (await c.body()) as { name?: string };
  const k: ApiKey = { id: store.uid("key_"), name: b.name?.trim() || "API key", key: "lmv-" + [...Array(3)].map(() => Math.random().toString(36).slice(2, 12)).join("") + Buffer.from(String(Date.now())).toString("hex").slice(0, 8), createdAt: Date.now(), enabled: true, uses: 0 };
  return store.put("apikeys", k.id, k);
});
on("PUT", "/keys/:id", async (c) => {
  const cur = await store.get<ApiKey>("apikeys", c.p.id);
  if (!cur) throw bad("not found", 404);
  const b = (await c.body()) as Partial<ApiKey>;
  return store.put("apikeys", cur.id, { ...cur, name: b.name ?? cur.name, enabled: b.enabled ?? cur.enabled });
});
on("DELETE", "/keys/:id", async (c) => store.del("apikeys", c.p.id));

/* ═════════ Logs ═════════ */
on("GET", "/logs", (c) => ({ logs: logsSince(Number(c.url.searchParams.get("since") || 0)) }));
on("DELETE", "/logs", () => clearLogs());

/* ═════════ MCP ═════════ */
on("GET", "/mcp", () => mcpStatus());
on("POST", "/mcp", async (c) => {
  const b = (await c.body()) as Partial<McpServer>;
  if (!b.name) throw bad("name required");
  const s: McpServer = { id: "m-" + store.uid().slice(0, 7), name: b.name, description: b.description, transport: b.transport || "http", command: b.command, args: b.args, env: b.env, url: b.url, headers: b.headers, enabled: b.enabled ?? true };
  await store.put("mcp", s.id, s);
  return s;
});
on("PUT", "/mcp/:id", async (c) => {
  const cur = (await listMcp()).find((x) => x.id === c.p.id);
  if (!cur) throw bad("not found", 404);
  const b = (await c.body()) as Partial<McpServer>;
  const next = { ...cur, ...b, id: cur.id, builtin: cur.builtin };
  await store.put("mcp", cur.id, next);
  if (b.enabled === false) await disconnect(cur.id);
  return next;
});
on("DELETE", "/mcp/:id", async (c) => {
  const cur = (await listMcp()).find((x) => x.id === c.p.id);
  if (cur?.builtin) throw bad("Built-in servers cannot be deleted; disable them instead");
  await disconnect(c.p.id);
  await store.del("mcp", c.p.id);
});
on("POST", "/mcp/:id/test", async (c) => {
  const cur = (await listMcp()).find((x) => x.id === c.p.id);
  if (!cur) throw bad("not found", 404);
  return testServer(cur);
});
on("POST", "/mcp/:id/connect", async (c) => {
  const cur = (await listMcp()).find((x) => x.id === c.p.id);
  if (!cur) throw bad("not found", 404);
  const l = await connect(cur, true);
  return { connection: l.conn, tools: l.tools };
});
on("POST", "/mcp/:id/disconnect", async (c) => disconnect(c.p.id));

/* ═════════ The local connector (bridge) ═════════ */
/**
 * A cloud deployment has no file system of its own. The connector is a small
 * program that runs on the user's own computer and executes the file and shell
 * operations for the instance. It authenticates with a shared token.
 */
async function bridgeToken(): Promise<string> {
  const env = process.env.LUMIVANE_BRIDGE_TOKEN || "";
  if (env) return env;
  const rec = await store.get<{ value: string }>("instance", "bridge-token");
  return rec?.value || "";
}
/** The machine that is currently connected (null when there is none). */
async function bridgeMachine(): Promise<bridge.BridgeSession | null> {
  return bridge.activeBridge();
}
on("GET", "/bridge/status", async () => {
  const sessions = await bridge.bridgeSessions();
  const active = await bridge.activeBridge();
  const token = await bridgeToken();
  return {
    configured: !!token,
    connected: !!active,
    activeId: active?.id || null,
    sessions: sessions.map((s) => ({ id: s.id, name: s.name, platform: s.platform, os: s.os, online: bridge.bridgeOnline(s), lastSeen: s.lastSeen, workspaceRoot: s.workspaceRoot, preferred: s.id === active?.id })),
  };
});
on("POST", "/bridge/token", async (c) => {
  const b = (await c.body()) as { token?: string };
  const cur = await bridgeToken();
  const next = (b.token ?? "").trim() || cur || "lmv-" + store.uid().slice(4, 16);
  await store.put("instance", "bridge-token", { value: next });
  log("info", "bridge", "The connector token was changed");
  return { token: next };
});
on("POST", "/bridge/prefer", async (c) => {
  const b = (await c.body()) as { id: string | null };
  await store.put("instance", "bridge-preferred", { id: b.id ?? "" });
  return { ok: true };
});
on("POST", "/bridge/register", async (c) => {
  const token = c.req.headers.get("x-lumivane-bridge") || "";
  const want = await bridgeToken();
  if (!want || token !== want) throw bad("The connector token is wrong.", 401);
  const b = (await c.body()) as { name: string; platform: string; os?: string; workspaceRoot?: string };
  const s = await bridge.registerBridge(b.name || "machine", b.platform || "unknown", b.os, b.workspaceRoot);
  log("info", "bridge", `Connector connected: ${s.name} (${s.platform})`);
  return s;
});
on("GET", "/bridge/jobs", async (c) => {
  const token = c.req.headers.get("x-lumivane-bridge") || "";
  const want = await bridgeToken();
  if (!want || token !== want) throw bad("The connector token is wrong.", 401);
  const id = c.url.searchParams.get("session") || "";
  await bridge.touchBridge(id);
  const job = await bridge.nextBridgeJob(id);
  return job || null;
});
on("POST", "/bridge/jobs/:id/result", async (c) => {
  const token = c.req.headers.get("x-lumivane-bridge") || "";
  const want = await bridgeToken();
  if (!want || token !== want) throw bad("The connector token is wrong.", 401);
  const b = (await c.body()) as { ok?: boolean; result?: unknown; error?: string };
  await bridge.finishBridgeJob(c.p.id, b.result, b.error);
  return { ok: true };
});

/* ═════════ Skills ═════════ */
on("GET", "/skills", () => listSkills());
on("POST", "/skills", async (c) => {
  const b = (await c.body()) as Partial<Skill>;
  const name = cleanName(b.name || "");
  if (!name || !b.instructions) throw bad("name and instructions required");
  if (await nameTaken(name)) throw bad(`A skill named "${name}" already exists. Choose another name or delete the existing skill first.`, 409);
  const s: Skill = { id: "sk-c-" + name, name, title: b.title || name, description: b.description || "", instructions: b.instructions, category: b.category || "Custom", source: "custom", enabled: true, createdAt: Date.now() };
  return store.put("skills", s.id, s);
});
on("PUT", "/skills/:id", async (c) => {
  const cur = await store.get<Skill>("skills", c.p.id);
  if (!cur) throw bad("not found", 404);
  const b = (await c.body()) as Partial<Skill>;
  const name = b.name != null ? cleanName(b.name) : cur.name;
  if (await nameTaken(name, cur.id)) throw bad(`A skill named "${name}" already exists. Choose another name.`, 409);
  const edited = b.instructions != null && b.instructions !== cur.instructions ? true : cur.edited;
  return store.put("skills", cur.id, { ...cur, ...b, name, id: cur.id, source: cur.source, edited });
});
on("DELETE", "/skills/:id", async (c) => store.del("skills", c.p.id));
on("POST", "/skills/import", async (c) => {
  const { url } = (await c.body()) as { url: string };
  try {
    const s = await importSkillsFromUrl(url);
    log("info", "skills", `Imported ${s.length} skill(s) from ${url}`, s.map((x) => "/" + x.name).join(", "));
    return s;
  } catch (e) {
    log("error", "skills", "Skill import failed", errMsg(e));
    throw bad(errMsg(e), 502);
  }
});

/* ═════════ Chats ═════════ */
on("GET", "/chats", async () => {
  const all = await store.list<Chat>("chats");
  return all.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt).map((c) => ({ id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt, pinned: c.pinned, projectId: c.projectId, count: c.messages.length, running: !!activeRunForChat(c.id) }));
});
/** A message that comes from outside (an import, an API call) can have only
 *  plain text — it is turned into the shape the app uses, so nothing breaks. */
function normalizeMessages(list: unknown): Msg[] {
  if (!Array.isArray(list)) return [];
  return (list as (Msg & { content?: unknown })[]).map((m) => {
    if (!m || typeof m !== "object") return m as Msg;
    if (Array.isArray(m.parts)) return { ...m, parts: m.parts } as Msg;
    const text = typeof m.content === "string" ? m.content : "";
    return { ...m, id: m.id || store.uid("m_"), createdAt: m.createdAt || Date.now(), role: m.role === "assistant" ? "assistant" : "user", parts: text ? [{ type: "text", text } as Part] : [] } as Msg;
  });
}

on("POST", "/chats", async (c) => {
  const b = (await c.body()) as { title?: string; messages?: Msg[]; from?: string; projectId?: string };
  const chat: Chat = { id: store.uid("chat_"), title: b.title || "New chat", createdAt: Date.now(), updatedAt: Date.now(), messages: normalizeMessages(b.messages), projectId: b.projectId };
  const saved = await store.put("chats", chat.id, chat);
  if (b.from) log("info", "chats", `Branched chat from ${b.from} → ${chat.id}`);
  return saved;
});
on("GET", "/chats/:id", async (c) => {
  const chat = await store.get<Chat>("chats", c.p.id);
  if (!chat) throw bad("not found", 404);
  const run = activeRunForChat(chat.id);
  /* A chat that was written with plain text messages is repaired on the fly. */
  const messages = normalizeMessages(chat.messages);
  return { ...chat, messages, activeRunId: run?.id };
});
on("PUT", "/chats/:id", async (c) => {
  const cur = await store.get<Chat>("chats", c.p.id);
  if (!cur) throw bad("not found", 404);
  if (activeRunForChat(cur.id)) throw bad("A run is active — stop it first", 409);
  const b = (await c.body()) as Partial<Chat>;
  const next = { ...cur, updatedAt: Date.now() } as Chat;
  if (b.title !== undefined) next.title = b.title.slice(0, 120) || "Untitled";
  if (b.messages) next.messages = normalizeMessages(b.messages);
  if (b.pinned !== undefined) next.pinned = b.pinned;
  if (b.activeSkills) next.activeSkills = b.activeSkills;
  if (b.projectId !== undefined) next.projectId = b.projectId;
  return store.put("chats", cur.id, next);
});
on("DELETE", "/chats/:id", async (c) => {
  const cur = await store.get<Chat>("chats", c.p.id);
  stopRunsFor(c.p.id);
  let cleanup: Awaited<ReturnType<typeof ws.cleanupProject>> | null = null;
  if (cur?.projectId) {
    // Only drop the project if no other chat still uses it (local folders are shared).
    const others = (await store.list<Chat>("chats")).filter((x) => x.id !== cur.id && x.projectId === cur.projectId);
    if (!others.length) cleanup = await ws.cleanupProject(cur.projectId);
    else log("info", "workspace", `Kept project ${cur.projectId} — still used by ${others.length} chat(s)`);
  }
  await store.del("chats", c.p.id);
  if (cleanup?.removed) {
    log("info", "workspace", cleanup.kind === "managed" || cleanup.kind === "cloud" ? `Chat deleted → removed workspace ${cleanup.dir} (${cleanup.files ?? 0} files, ${Math.round((cleanup.bytes ?? 0) / 1024)} KB)${cleanup.killed ? ` and stopped ${cleanup.killed} process(es)` : ""}` : `Chat deleted → unlinked local folder ${cleanup.dir} (your files were kept)${cleanup.killed ? ` and stopped ${cleanup.killed} process(es)` : ""}`);
  }
  return { ok: true, cleanup };
});
function stopRunsFor(chatId: string) {
  const r = activeRunForChat(chatId);
  if (r) stopRun(r.id);
}
on("POST", "/chats/:id/title", async (c) => {
  const chat = await store.get<Chat>("chats", c.p.id);
  if (!chat) throw bad("not found", 404);
  const first = chat.messages.find((m) => m.role === "user");
  const t = first?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").slice(0, 600) || "";
  try {
    const r = await completeChat((await store.getSettings()).lastRef || "auto", { messages: [{ role: "user", content: `Write a concise 3-6 word title for this conversation. Reply with ONLY the title, no quotes.\n\n${t}` }], max_tokens: 30 });
    const raw = r.text.replace(/["\n]/g, "").trim();
    // A weak model may echo the whole question — fall back to a trimmed caption.
    const fallback = (t.split(/\s+/).slice(0, 6).join(" ") + "…").replace(/[.,;:]$/, "");
    const title = !raw ? fallback : raw.length > 42 ? fallback : raw.slice(0, 60);
    if (title) await store.put("chats", chat.id, { ...chat, title });
    return { title };
  } catch (e) {
    throw bad(errMsg(e), 502);
  }
});

/* ═════════ Runs ═════════ */
on("POST", "/runs", async (c) => {
  const b = (await c.body()) as { chatId: string; text?: string; attachments?: any[]; ref?: string; resume?: boolean; flags?: { thinking?: boolean; web?: boolean; agent?: boolean } };
  const run = await startRun({ chatId: b.chatId, user: b.text !== undefined ? { text: b.text, attachments: b.attachments } : undefined, ref: b.ref, flags: b.flags || {}, resume: !!b.resume });
  return { runId: run.id, chatId: run.chatId, assistantId: run.msg.id };
});
on("GET", "/runs/:id/events", (c) => {
  const run = getRun(c.p.id);
  if (!run) throw bad("Run not found (finished and expired, or server restarted)", 404);
  const from = Number(c.url.searchParams.get("from") || 0);
  const enc = new TextEncoder();
  let unsub: (() => void) | undefined;
  let hb: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream({
    start(ctl) {
      const send = (s: string) => {
        try { ctl.enqueue(enc.encode(s)); } catch { /* closed */ }
      };
      unsub = subscribe(run, from, (ev) => {
        send(`data: ${JSON.stringify(ev)}\n\n`);
        if (ev.t === "end") {
          clearInterval(hb);
          setTimeout(() => { try { ctl.close(); } catch { /* closed */ } }, 20);
        }
      });
      hb = setInterval(() => send(`: hb\n\n`), 12000);
      if (run.status !== "running" && run.events.at(-1)?.t === "end" && from >= run.events.length) ctl.close();
    },
    cancel() {
      unsub?.();
      clearInterval(hb);
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" } });
});
on("POST", "/runs/:id/stop", (c) => ({ ok: stopRun(c.p.id) }));
on("POST", "/runs/:id/approve", async (c) => {
  const b = (await c.body()) as { toolId: string; allow: boolean; always?: boolean };
  return { ok: approveTool(c.p.id, b.toolId, b.allow, b.always) };
});

/* ═════════ Projects / workspace ═════════ */
async function proj(id: string) {
  const p = await ws.getProject(id);
  if (!p) throw bad("Project not found", 404);
  return p;
}
on("GET", "/projects", () => ws.listProjects());
on("POST", "/projects/local", async (c) => {
  const b = (await c.body()) as { path: string; chatId?: string };
  const p = await ws.addLocalProject(b.path, b.chatId);
  if (b.chatId) {
    const chat = await store.get<Chat>("chats", b.chatId);
    if (chat) await store.put("chats", chat.id, { ...chat, projectId: p.id });
  }
  log("info", "workspace", `Local folder attached: ${p.dir}`);
  return p;
});
on("POST", "/projects/for-chat", async (c) => {
  const b = (await c.body()) as { chatId: string };
  const chat = await store.get<Chat>("chats", b.chatId);
  if (!chat) throw bad("chat not found", 404);
  return ws.ensureChatProject(chat);
});
on("PUT", "/projects/:id", async (c) => {
  const p = await proj(c.p.id);
  const b = (await c.body()) as { allowAll?: boolean };
  const next = { ...p, allowAll: b.allowAll ?? p.allowAll };
  return store.put("projects", p.id, next);
});
on("DELETE", "/projects/:id", async (c) => {
  const p = await proj(c.p.id);
  const out = await ws.cleanupProject(p.id);
  // detach the project from every chat that used it
  const chats = await store.list<Chat>("chats");
  for (const ch of chats) if (ch.projectId === p.id) {
    const next = { ...ch, projectId: undefined };
    await store.put("chats", ch.id, next);
  }
  log("info", "workspace", out.kind === "managed" ? `Workspace deleted: ${out.dir} (${out.files ?? 0} files)` : `Local folder unlinked: ${out.dir} (files kept)`);
  return out;
});
on("GET", "/workspace/:pid/tree", async (c) => ws.listDir(await proj(c.p.pid), c.url.searchParams.get("path") || ""));
on("GET", "/workspace/:pid/stats", async (c) => {
  const p = await proj(c.p.pid);
  const appRoot = await ws.detectAppRoot(p);
  const size = await ws.dirSize(p);
  return { ...size, procs: ws.listProcs(p.id), project: p, appRoot, hasNodeModules: await ws.hasNodeModules(p, appRoot) };
});
on("GET", "/workspace/:pid/search", async (c) => {
  const p = await proj(c.p.pid);
  const q = (c.url.searchParams.get("q") || "").trim();
  if (!q) return { results: [], files: 0 };
  const sub = c.url.searchParams.get("path") || "";
  const include = c.url.searchParams.get("include") || "";
  const max = Math.min(500, Number(c.url.searchParams.get("max") || 200));
  const hits = await ws.grep(p, q, sub, include, max);
  const files = new Set(hits.map((h) => h.split(":")[0]));
  return { results: hits, files: files.size, truncated: hits.length >= max };
});
on("GET", "/workspace/:pid/artifacts", async (c) => {
  const p = await proj(c.p.pid);
  const limit = Math.min(500, Number(c.url.searchParams.get("limit") || 200));
  const all = await ws.listArtifacts(p, limit);
  const q = (c.url.searchParams.get("q") || "").toLowerCase();
  const kind = c.url.searchParams.get("kind") || "";
  const items = all.filter((a) => (!q || a.path.toLowerCase().includes(q)) && (!kind || a.kind === kind));
  return { items, total: all.length };
});
on("GET", "/workspace/:pid/file", async (c) => ws.readText(await proj(c.p.pid), c.url.searchParams.get("path") || ""));
on("PUT", "/workspace/:pid/file", async (c) => {
  const b = (await c.body()) as { path: string; content: string };
  await ws.writeText(await proj(c.p.pid), b.path, b.content);
});
on("DELETE", "/workspace/:pid/file", async (c) => ws.removePath(await proj(c.p.pid), c.url.searchParams.get("path") || ""));
on("POST", "/workspace/:pid/mkdir", async (c) => {
  const b = (await c.body()) as { path: string };
  await ws.mkdir(await proj(c.p.pid), b.path);
});
on("POST", "/workspace/:pid/move", async (c) => {
  const b = (await c.body()) as { from: string; to: string };
  await ws.movePath(await proj(c.p.pid), b.from, b.to);
});
on("GET", "/workspace/:pid/download", async (c) => {
  const p = await proj(c.p.pid);
  const rel = c.url.searchParams.get("path") || "";
  const st = await ws.statFile(p, rel);
  if (!st.exists && rel) throw bad("not found", 404);
  if (!st.dir && st.exists) {
    const data = await ws.readBinary(p, rel);
    if (!data) throw bad("not found", 404);
    return new Response(new Uint8Array(data), { headers: { "content-type": mimeOf(rel), "content-disposition": `attachment; filename="${path.posix.basename(rel)}"` } });
  }
  const buf = await ws.zipBuffer(p, rel);
  return new Response(new Uint8Array(buf), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${path.posix.basename(rel || p.name)}.zip"` } });
});
on("GET", "/workspace/:pid/raw/*", async (c) => {
  const p = await proj(c.p.pid);
  let rel = c.p.rest || "index.html";
  const st = await ws.statFile(p, rel);
  if (st.dir) rel = rel ? `${rel}/index.html` : "index.html";
  const data = await ws.readBinary(p, rel);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "content-type": mimeOf(rel), "cache-control": "no-cache" } });
});
on("POST", "/workspace/:pid/publish", async (c) => {
  const b = (await c.body()) as { dir?: string };
  const p = await proj(c.p.pid);
  let url: string;
  try {
    url = await ws.publishDir(p, b.dir || "", ws.slugify(p.name));
  } catch (e) {
    // A missing index.html or a folder that does not exist is a request error,
    // not a fault of the server.
    throw bad(errMsg(e), 400);
  }
  log("info", "workspace", `Published ${p.name} → ${url}`);
  return { url };
});
on("GET", "/published", async () => {
  const all = await published.listPublished();
  return all.map((r) => ({ slug: r.slug, url: `/p/${r.slug}/`, at: r.at, machine: r.machine }));
});
on("DELETE", "/published/:slug", async (c) => {
  await published.deletePublished(c.p.slug);
  return { ok: true };
});
on("POST", "/workspace/upload", async (c) => {
  const fd = await c.req.formData();
  const chatId = String(fd.get("chatId") || "");
  const chat = await store.get<Chat>("chats", chatId);
  if (!chat) throw bad("chat not found", 404);
  const p = await ws.ensureChatProject(chat);
  const extract = fd.get("extract") !== "false";
  const paths: string[] = JSON.parse(String(fd.get("paths") || "[]"));
  const files = fd.getAll("file").filter((f): f is File => typeof f !== "string");
  const out: any[] = [];
  const folders = new Map<string, { n: number; size: number }>();
  for (const [i, f] of files.entries()) {
    const rel = (paths[i] || f.name).replace(/\\/g, "/").replace(/^\/+/, "");
    if (rel.includes("..")) continue;
    const buf = Buffer.from(await f.arrayBuffer());
    if (rel.includes("/")) {
      ws.writeText(p, rel, buf);
      const top = rel.split("/")[0];
      const cur = folders.get(top) || { n: 0, size: 0 };
      folders.set(top, { n: cur.n + 1, size: cur.size + buf.length });
      continue;
    }
    const dest = `uploads/${rel}`;
    ws.writeText(p, dest, buf);
    const att: any = { name: f.name, type: f.type || mimeOf(f.name), size: buf.length, path: dest, isImage: (f.type || "").startsWith("image/") };
    if (extract && /\.(zip|tar|tgz|tar\.gz)$/i.test(f.name)) {
      try {
        const base = f.name.replace(/\.(zip|tar|tgz|tar\.gz)$/i, "");
        const files2 = await ws.extractArchive(p, dest, `uploads/${base}`);
        att.extracted = `extracted to uploads/${base}/ (${files2.length} files)`;
      } catch (e) {
        att.extracted = "could not extract: " + errMsg(e);
        log("warn", "workspace", `Archive extraction failed for ${f.name}`, errMsg(e));
      }
    }
    out.push(att);
  }
  for (const [name, v] of folders) out.push({ name, type: "folder", size: v.size, path: name, extracted: `folder with ${v.n} files loaded into the workspace` });
  return { project: p, attachments: out };
});

/* ═════════ Terminal ═════════ */
on("GET", "/terminal/:pid/stream", async (c) => {
  const p = await proj(c.p.pid);
  const from = Number(c.url.searchParams.get("from") || 0);
  const t = ws.term(p.id);
  const enc = new TextEncoder();
  let fn: ((x: { n: number; t: string }) => void) | undefined;
  let hb: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream({
    start(ctl) {
      const send = (s: string) => { try { ctl.enqueue(enc.encode(s)); } catch { /* closed */ } };
      for (const ch of t.chunks) if (ch.n > from) send(`data: ${JSON.stringify(ch)}\n\n`);
      fn = (ch) => send(`data: ${JSON.stringify(ch)}\n\n`);
      t.listeners.add(fn);
      hb = setInterval(() => send(`: hb\n\n`), 12000);
    },
    cancel() {
      if (fn) t.listeners.delete(fn);
      clearInterval(hb);
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
});
on("POST", "/terminal/:pid/exec", async (c) => {
  const p = await proj(c.p.pid);
  const b = (await c.body()) as { command: string; background?: boolean };
  if (ws.isDangerous(b.command)) throw bad("Refused: destructive command");
  const run = ws.runCommand(p, b.command, { background: b.background, timeoutSec: 3600 });
  if (isServerless()) {
    // A serverless function may only be put to sleep when nothing is running:
    // the command is awaited so that it is not killed in the middle. A
    // background command (a dev server) only holds the function for a while.
    await Promise.race([run.catch(() => undefined), new Promise((r) => setTimeout(r, 240_000))]);
    return { ok: true };
  }
  void run;
  return { ok: true };
});
on("POST", "/terminal/:pid/kill", async (c) => {
  const b = (await c.body()) as { pid: number };
  return { ok: ws.killProc(c.p.pid, b.pid) };
});
on("POST", "/terminal/:pid/clear", async (c) => {
  const t = ws.term(c.p.pid);
  t.chunks = [];
  t.size = 0;
});
on("GET", "/terminal/:pid/procs", (c) => ws.listProcs(c.p.pid));

on("GET", "/fs/browse", async (c) => {
  const machine = await bridgeMachine();
  if (isServerless()) {
    // The cloud has no disk of its own — the folders come from the connected machine.
    if (!machine) throw bad(NO_MACHINE, 501);
    const q = c.url.searchParams.get("path") || "";
    const r = await bridge.runOnBridge<{ path: string; parent: string | null; entries: { name: string; type: string }[] }>(machine.id, "fs.browse", { path: q });
    return { path: r.path, parent: r.parent, dirs: r.entries.filter((e) => e.type === "dir" && !e.name.startsWith(".")).map((e) => e.name).sort(), home: machine.workspaceRoot ? path.dirname(machine.workspaceRoot) : "" };
  }
  const q = c.url.searchParams.get("path") || os.homedir();
  const abs = path.resolve(q);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw bad("Not a directory");
  const dirs: string[] = [];
  try {
    for (const d of fs.readdirSync(abs, { withFileTypes: true })) if (d.isDirectory() && !d.name.startsWith(".")) dirs.push(d.name);
  } catch { /* permission */ }
  return { path: abs, parent: path.dirname(abs) === abs ? null : path.dirname(abs), dirs: dirs.sort(), home: os.homedir() };
});

/* ═════════ Media ═════════ */
on("GET", "/media", () => listMedia());
on("GET", "/media/download-all", async () => {
  const items = await listMedia();
  const AdmZip = (await import("adm-zip")).default;
  const zip = new AdmZip();
  let n = 0;
  for (const it of items) {
    if (!it.file || it.status !== "done") continue;
    const abs = path.join(DATA_DIR, "media", path.basename(it.file));
    const ext = it.kind === "video" ? "mp4" : "png";
    const base = (it.prompt || it.id).replace(/[^\w-]+/g, "_").slice(0, 40) || it.id;
    const entry = `${it.kind === "video" ? "videos" : "images"}/${base}-${it.id.slice(-6)}.${ext}`;
    if (mediaDriver() === "blob") {
      const data = await readMedia(it.file);
      if (!data) continue;
      zip.addFile(entry, data.buf);
    } else {
      if (!fs.existsSync(/*turbopackIgnore: true*/ abs)) continue;
      zip.addLocalFile(abs, entry);
    }
    n++;
  }
  if (!n) throw bad("nothing to download", 404);
  const buf = zip.toBuffer();
  return new Response(new Uint8Array(buf), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="lumivane-media-${new Date().toISOString().slice(0, 10)}.zip"` } });
});
on("POST", "/media/image", async (c) => {
  const b = await c.body();
  try {
    // More than one image becomes a background queue so the UI never blocks
    // (free providers are paced automatically).
    if ((b.n || 1) > 1) return await submitImageBatch(b);
    return await generateImage(b);
  } catch (e) {
    log("error", "media", `Image generation failed (${b.providerId} / ${b.modelId})`, errMsg(e));
    throw bad(errMsg(e), 502);
  }
});
on("POST", "/media/video", async (c) => {
  const b = await c.body();
  try {
    return await submitVideo(b);
  } catch (e) {
    log("error", "media", `Video submission failed (${b.providerId} / ${b.modelId})`, errMsg(e));
    throw bad(errMsg(e), 502);
  }
});
on("GET", "/media/file/:id", async (c) => {
  const it = await store.get<MediaItem>("media", c.p.id.replace(/\.\w+$/, ""));
  if (!it?.file) return J({ error: "not found" }, 404);
  try {
    const download = !!c.url.searchParams.get("download");
    return await serveMedia(download ? { ...it, name: mediaDownloadName(it) } : it, c.req, download);
  } catch (e) {
    log("error", "media", `Could not serve ${it.id}`, errMsg(e));
    return J({ error: "the file could not be read" }, 500);
  }
});
on("PUT", "/media/:id", async (c) => {
  const it = await store.get<MediaItem>("media", c.p.id);
  if (!it) throw bad("not found", 404);
  const b = (await c.body()) as Partial<MediaItem>;
  return store.put("media", it.id, { ...it, favorite: b.favorite ?? it.favorite });
});
on("DELETE", "/media/:id", async (c) => deleteMedia(c.p.id));
on("POST", "/media/enhance", async (c) => {
  const b = (await c.body()) as { prompt: string; kind: string };
  const r = await completeChat((await store.getSettings()).lastRef || "auto", {
    messages: [
      { role: "system", content: `You rewrite short ideas into a rich, vivid ${b.kind === "video" ? "video generation prompt (subject, action, camera movement, lighting, style, mood)" : "image generation prompt (subject, composition, lighting, style, lens, detail)"}. Reply with ONLY the improved prompt in one paragraph.` },
      { role: "user", content: b.prompt },
    ],
    max_tokens: 400,
  }).catch((e) => {
    throw bad(errMsg(e), 502);
  });
  return { prompt: r.text.trim() };
});

/* ═════════ Dev-server preview proxy ═════════ */
async function proxyHandler(c: Ctx) {
  const port = Number(c.p.port);
  if (!port || port < 1024 || port > 65535) throw bad("invalid port");
  const rest = c.p.rest || "";
  const target = `http://127.0.0.1:${port}/${rest}${c.url.search}`;
  const headers = new Headers(c.req.headers);
  headers.delete("host");
  headers.delete("accept-encoding");
  headers.set("host", `127.0.0.1:${port}`);
  let r: Response;
  try {
    r = await fetch(target, { method: c.req.method, headers, body: ["GET", "HEAD"].includes(c.req.method) ? undefined : await c.req.arrayBuffer(), redirect: "manual" });
  } catch {
    return new Response(`<html><body style="font-family:system-ui;background:#0b0d12;color:#cbd5e1;padding:32px"><h3>Nothing is listening on port ${port}</h3><p>Start the dev server in the workspace terminal (for example <code>npm run dev -- -p ${port}</code>) and reload the preview.</p></body></html>`, { status: 502, headers: { "content-type": "text/html" } });
  }
  const h = new Headers(r.headers);
  h.delete("content-encoding");
  h.delete("content-length");
  h.delete("x-frame-options");
  h.delete("content-security-policy");
  const loc = h.get("location");
  if (loc && loc.startsWith("/")) h.set("location", `/api/proxy/${port}${loc}`);
  const ct = h.get("content-type") || "";
  if (ct.includes("text/html")) {
    let html = await r.text();
    html = html.replace(/(\s(?:href|src|action)=["'])\/(?!\/|api\/proxy)/g, `$1/api/proxy/${port}/`);
    return new Response(html, { status: r.status, headers: h });
  }
  return new Response(r.body, { status: r.status, headers: h });
}
for (const m of ["GET", "POST", "PUT", "DELETE", "PATCH"]) {
  on(m, "/proxy/:port/*", proxyHandler);
  on(m, "/proxy/:port", proxyHandler);
}
