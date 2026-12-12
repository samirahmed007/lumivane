import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as store from "./store";
import { seedAll } from "./providers";
import { fetchUrlText, webSearch } from "./web";
import { log, errMsg } from "./logbuf";
import type { McpConnection, McpServer } from "./types";

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}
interface Live {
  client?: Client;
  conn: McpConnection;
  tools: McpTool[];
  connecting?: Promise<void>;
}
const g = globalThis as typeof globalThis & { __lmvMcp?: Map<string, Live>; __lmvThoughts?: unknown[] };
const live = (g.__lmvMcp ??= new Map<string, Live>());
const thoughts = (g.__lmvThoughts ??= []);

export async function listMcp(): Promise<McpServer[]> {
  await seedAll();
  const all = await store.list<McpServer>("mcp");
  return all.sort((a, b) => Number(!!b.builtin) - Number(!!a.builtin) || a.name.localeCompare(b.name));
}

/* ───────────── Built-in servers ───────────── */
const obj = (props: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties: props, required });
const BUILTIN: Record<string, { tools: McpTool[]; call: (tool: string, a: Record<string, any>, ctx: { projectId?: string }) => Promise<string> }> = {
  "sequential-thinking": {
    tools: [
      {
        name: "sequentialthinking",
        description: "Record one step of a structured thinking process. Use for planning/decomposing hard problems, revising earlier thoughts, branching.",
        inputSchema: obj({ thought: { type: "string" }, thoughtNumber: { type: "number" }, totalThoughts: { type: "number" }, nextThoughtNeeded: { type: "boolean" }, isRevision: { type: "boolean" }, revisesThought: { type: "number" } }, ["thought", "thoughtNumber", "totalThoughts", "nextThoughtNeeded"]),
      },
    ],
    async call(_t, a) {
      thoughts.push(a);
      if (thoughts.length > 500) thoughts.splice(0, 100);
      return JSON.stringify({ thoughtNumber: a.thoughtNumber, totalThoughts: a.totalThoughts, nextThoughtNeeded: a.nextThoughtNeeded, thoughtHistoryLength: thoughts.length });
    },
  },
  memory: {
    tools: [
      { name: "memory_set", description: "Store a durable note (survives context compaction & new chats). scope: 'global' or 'project'.", inputSchema: obj({ key: { type: "string" }, value: { type: "string" }, scope: { type: "string" } }, ["key", "value"]) },
      { name: "memory_get", description: "Read a stored note by key.", inputSchema: obj({ key: { type: "string" }, scope: { type: "string" } }, ["key"]) },
      { name: "memory_list", description: "List all stored keys.", inputSchema: obj({ scope: { type: "string" } }) },
      { name: "memory_search", description: "Search notes by text.", inputSchema: obj({ query: { type: "string" } }, ["query"]) },
      { name: "memory_delete", description: "Delete a note.", inputSchema: obj({ key: { type: "string" }, scope: { type: "string" } }, ["key"]) },
    ],
    async call(t, a, ctx) {
      const pre = a.scope === "project" && ctx.projectId ? `${ctx.projectId}:` : "g:";
      const all = await store.list<{ key: string; value: string; updated: number }>("memory");
      const mine = all.filter((x) => x.key.startsWith(pre));
      if (t === "memory_set") {
        await store.put("memory", pre + a.key, { key: pre + a.key, value: String(a.value), updated: Date.now() });
        return `Stored '${a.key}'.`;
      }
      if (t === "memory_get") return mine.find((x) => x.key === pre + a.key)?.value ?? `No note for '${a.key}'.`;
      if (t === "memory_list") return mine.map((x) => x.key.slice(pre.length)).join("\n") || "(empty)";
      if (t === "memory_search") return mine.filter((x) => (x.key + x.value).toLowerCase().includes(String(a.query).toLowerCase())).map((x) => `${x.key.slice(pre.length)}: ${x.value.slice(0, 300)}`).join("\n") || "No matches.";
      if (t === "memory_delete") {
        await store.del("memory", pre + a.key);
        return `Deleted '${a.key}'.`;
      }
      throw new Error("Unknown tool " + t);
    },
  },
  time: {
    tools: [{ name: "current_time", description: "Current date and time, optionally for an IANA timezone.", inputSchema: obj({ timezone: { type: "string" } }) }],
    async call(_t, a) {
      const tz = a.timezone || undefined;
      const d = new Date();
      try {
        return `${d.toLocaleString("en-US", { timeZone: tz, dateStyle: "full", timeStyle: "long" })} (ISO ${d.toISOString()})`;
      } catch {
        return `Invalid timezone. UTC: ${d.toISOString()}`;
      }
    },
  },
  fetch: {
    tools: [
      { name: "fetch_url", description: "Fetch a URL and return readable text.", inputSchema: obj({ url: { type: "string" }, max_chars: { type: "number" } }, ["url"]) },
      { name: "web_search", description: "Free web search (no API key). Returns titles, urls, snippets.", inputSchema: obj({ query: { type: "string" } }, ["query"]) },
    ],
    async call(t, a) {
      if (t === "fetch_url") return fetchUrlText(String(a.url), Number(a.max_chars) || 20000);
      const r = await webSearch(String(a.query));
      return r.hits.map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet}`).join("\n") || "No results: " + r.error;
    },
  },
};

/* ───────────── Connections ───────────── */
function blank(cfg: McpServer): Live {
  return { conn: { status: "disconnected", connected: false, transport: cfg.transport, toolCount: 0 }, tools: [] };
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`${what} timed out after ${ms / 1000}s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        res(v);
      },
      (e) => {
        clearTimeout(t);
        rej(e);
      },
    );
  });
}

export async function connect(cfg: McpServer, force = false): Promise<Live> {
  let l = live.get(cfg.id);
  if (!l) {
    l = blank(cfg);
    live.set(cfg.id, l);
  }
  if (l.conn.connected && !force) return l;
  if (l.connecting) {
    await l.connecting;
    return l;
  }
  const L = l;
  L.connecting = (async () => {
    const t0 = Date.now();
    L.conn = { ...L.conn, status: "connecting", connected: false, error: undefined, transport: cfg.transport };
    try {
      if (cfg.transport === "builtin") {
        const b = BUILTIN[cfg.builtinId || ""];
        if (!b) throw new Error("Unknown built-in server " + cfg.builtinId);
        L.tools = b.tools;
        L.conn = { status: "connected", connected: true, transport: "builtin", toolCount: b.tools.length, latencyMs: 0, serverInfo: { name: cfg.name, version: "built-in" }, protocolVersion: "in-process", connectedAt: Date.now(), lastCheckedAt: Date.now() };
        return;
      }
      if (L.client) await L.client.close().catch(() => undefined);
      const mk = (): Client => new Client({ name: "lumivane", version: "2.0.0" }, { capabilities: {} });
      let client = mk();
      const tryConnect = async (kind: "stdio" | "http" | "sse") => {
        client = mk();
        if (kind === "stdio") {
          if (!cfg.command) throw new Error("Missing command");
          const env: Record<string, string> = {};
          for (const [k, v] of Object.entries(process.env)) if (typeof v === "string" && !["NODE_ENV", "DATABASE_URL", "PORT"].includes(k)) env[k] = v;
          await withTimeout(client.connect(new StdioClientTransport({ command: cfg.command, args: cfg.args || [], env: { ...env, ...(cfg.env || {}) } })), 90000, "stdio connect");
        } else {
          if (!cfg.url) throw new Error("Missing URL");
          const opts = { requestInit: { headers: cfg.headers || {} } };
          const tr = kind === "http" ? new StreamableHTTPClientTransport(new URL(cfg.url), opts) : new SSEClientTransport(new URL(cfg.url), opts);
          await withTimeout(client.connect(tr), 30000, `${kind} connect`);
        }
      };
      if (cfg.transport === "stdio") await tryConnect("stdio");
      else if (cfg.transport === "sse") await tryConnect("sse");
      else {
        try {
          await tryConnect("http");
        } catch (e1) {
          try {
            await tryConnect("sse");
          } catch {
            throw e1;
          }
        }
      }
      const tl = await withTimeout(client.listTools(), 30000, "tools/list");
      L.client = client;
      L.tools = tl.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema as Record<string, unknown> }));
      const sv = client.getServerVersion();
      L.conn = { status: "connected", connected: true, transport: cfg.transport, toolCount: L.tools.length, latencyMs: Date.now() - t0, serverInfo: { name: sv?.name, version: sv?.version }, protocolVersion: (client.transport as { protocolVersion?: string } | undefined)?.protocolVersion || "2025-03-26", connectedAt: Date.now(), lastCheckedAt: Date.now() };
      log("info", "mcp", `MCP connected: ${cfg.name} (${L.tools.length} tools, ${Date.now() - t0}ms)`);
    } catch (e) {
      L.conn = { status: "error", connected: false, transport: cfg.transport, toolCount: 0, error: errMsg(e).slice(0, 500), lastCheckedAt: Date.now() };
      L.tools = [];
      log("warn", "mcp", `MCP connection failed: ${cfg.name}`, errMsg(e));
    } finally {
      L.connecting = undefined;
    }
  })();
  await L.connecting;
  return L;
}

export async function disconnect(id: string) {
  const l = live.get(id);
  if (l?.client) await l.client.close().catch(() => undefined);
  live.delete(id);
}

export async function mcpStatus(): Promise<{ server: McpServer; connection: McpConnection; tools: McpTool[] }[]> {
  const all = await listMcp();
  return all.map((server) => {
    const l = live.get(server.id);
    const connection: McpConnection = l?.conn ?? { status: server.transport === "builtin" && server.enabled ? "connected" : "disconnected", connected: server.transport === "builtin" && server.enabled, transport: server.transport, toolCount: server.transport === "builtin" ? BUILTIN[server.builtinId || ""]?.tools.length || 0 : 0, serverInfo: server.transport === "builtin" ? { name: server.name, version: "built-in" } : undefined, protocolVersion: server.transport === "builtin" ? "in-process" : undefined };
    return { server, connection, tools: l?.tools ?? (server.transport === "builtin" ? BUILTIN[server.builtinId || ""]?.tools || [] : []) };
  });
}

export async function testServer(cfg: McpServer) {
  const wasConnected = live.get(cfg.id)?.conn.connected;
  const l = await connect(cfg, true);
  const out = { ok: l.conn.connected, connection: l.conn, tools: l.tools };
  if (!wasConnected && cfg.transport === "stdio") await disconnect(cfg.id);
  return out;
}

/** Tools from every enabled server (connects lazily, tolerant of failures). */
export async function collectTools(): Promise<{ server: McpServer; tools: McpTool[] }[]> {
  const servers = (await listMcp()).filter((s) => s.enabled);
  const res = await Promise.all(
    servers.map(async (server) => {
      try {
        const l = await withTimeout(connect(server), 100000, "connect");
        return { server, tools: l.conn.connected ? l.tools : [] };
      } catch {
        return { server, tools: [] as McpTool[] };
      }
    }),
  );
  return res.filter((r) => r.tools.length);
}

export async function callMcp(serverRef: string, tool: string, args: Record<string, unknown>, ctx: { projectId?: string } = {}): Promise<string> {
  const servers = await listMcp();
  const cfg = servers.find((s) => s.id === serverRef || s.name.toLowerCase() === serverRef.toLowerCase() || (s.builtinId && s.builtinId === serverRef));
  if (!cfg) throw new Error(`MCP server '${serverRef}' not found. Available: ${servers.map((s) => s.id).join(", ")}`);
  if (!cfg.enabled) throw new Error(`MCP server '${cfg.name}' is disabled`);
  if (cfg.transport === "builtin") {
    const b = BUILTIN[cfg.builtinId || ""];
    if (!b?.tools.some((t) => t.name === tool)) throw new Error(`Tool '${tool}' not in ${cfg.name}. Tools: ${b?.tools.map((t) => t.name).join(", ")}`);
    return b.call(tool, args, ctx);
  }
  const l = await connect(cfg);
  if (!l.client || !l.conn.connected) throw new Error(`MCP server '${cfg.name}' is not connected: ${l.conn.error || "unknown error"}`);
  const r = await l.client.callTool({ name: tool, arguments: args }, undefined, { timeout: 10 * 60 * 1000, resetTimeoutOnProgress: true });
  const content = (r.content as { type: string; text?: string; data?: string; mimeType?: string; resource?: { text?: string; uri?: string } }[]) || [];
  const text = content.map((c) => (c.type === "text" ? c.text : c.type === "resource" ? c.resource?.text || c.resource?.uri : `[${c.type} ${c.mimeType || ""}]`)).join("\n");
  if (r.isError) throw new Error(text || "tool returned an error");
  return text;
}

export async function mcpCatalogText(compact = false): Promise<string> {
  const cat = await collectTools();
  if (!cat.length) return "";
  const lines: string[] = [];
  for (const { server, tools } of cat) {
    for (const t of tools.slice(0, compact ? 12 : 25)) {
      const props = Object.keys(((t.inputSchema as { properties?: Record<string, unknown> })?.properties as Record<string, unknown>) || {});
      const desc = (t.description || "").replace(/\s+/g, " ").slice(0, compact ? 60 : 140);
      lines.push(`- ${server.id} :: ${t.name}(${props.join(", ")}) — ${desc}`);
    }
  }
  return lines.slice(0, compact ? 40 : 80).join("\n");
}
