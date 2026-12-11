import * as store from "./store";
import { log, errMsg } from "./logbuf";

/* ──────────────────────────────────────────────────────────────
   The local connector ("bridge").

   A cloud deployment has no file system of its own. To let the agent, the
   skills and the workspace work on the user's own machine, a small connector
   runs there and this module talks to it.

     browser ──► cloud (LLM, providers, chats, media)
                    │
                    │  job queue (this module)
                    ▼
                 connector ──► your disk, shell, processes

   The connector registers itself, keeps a heartbeat and pulls the jobs the
   cloud enqueues. Every job carries the machine paths; the result comes back
   the same way. Nothing of the local machine is reachable without the shared
   token (LUMIVANE_BRIDGE_TOKEN).
   ────────────────────────────────────────────────────────────── */

export const BRIDGE_TOKEN = process.env.LUMIVANE_BRIDGE_TOKEN || "";

/** A machine that is connected to this instance. */
export interface BridgeSession {
  id: string;
  /** The name of the machine, e.g. "DESKTOP-ABC". */
  name: string;
  /** "win32", "darwin", "linux". */
  platform: string;
  /** A readable label, e.g. "Windows 11". */
  os?: string;
  /** The shared secret the connector uses (only its hash is kept here). */
  tokenHash: string;
  /** The folder on that machine where managed workspaces are created. */
  workspaceRoot?: string;
  lastSeen: number;
  createdAt: number;
}

/** One command for the connector. */
export interface BridgeJob {
  id: string;
  sessionId: string;
  /** "fs.browse", "fs.read", "shell.exec", … */
  cmd: string;
  args: Record<string, unknown>;
  status: "pending" | "running" | "done" | "error";
  result?: unknown;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

/** A machine is "online" when it sent a heartbeat in the last 45 seconds. */
export const ONLINE_WINDOW_MS = 45_000;

export function bridgeConfigured(): boolean {
  return !!BRIDGE_TOKEN;
}

export function hashToken(t: string): string {
  // A short, dependency-free digest: the token itself is never stored.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < t.length; i++) {
    h1 = Math.imul(h1 ^ t.charCodeAt(i), 16777619) >>> 0;
    h2 = Math.imul(h2 + t.charCodeAt(i) * (i + 7), 2246822519) >>> 0;
  }
  return `${h1.toString(36)}.${h2.toString(36)}.${t.length.toString(36)}`;
}

export function bridgeTokenOk(token?: string | null): boolean {
  if (!BRIDGE_TOKEN) return false;
  if (!token) return false;
  return hashToken(token) === BRIDGE_TOKEN_HASH;
}

/** The hash of the configured token, computed once. */
export const BRIDGE_TOKEN_HASH = BRIDGE_TOKEN ? hashToken(BRIDGE_TOKEN) : "";

/* ───────────── Sessions ───────────── */

export async function bridgeSessions(): Promise<BridgeSession[]> {
  try {
    return await store.list<BridgeSession>("bridges");
  } catch {
    return [];
  }
}

export async function bridgeSession(id: string): Promise<BridgeSession | null> {
  return store.get<BridgeSession>("bridges", id);
}

export function bridgeOnline(s: BridgeSession | null | undefined): boolean {
  return !!s && Date.now() - s.lastSeen < ONLINE_WINDOW_MS;
}

/** The connector that is currently online (the most recent one). */
export async function activeBridge(): Promise<BridgeSession | null> {
  const list = await bridgeSessions();
  const online = list.filter((s) => bridgeOnline(s)).sort((a, b) => b.lastSeen - a.lastSeen);
  if (!online.length) return null;
  // The machine the user picked wins; otherwise the one that spoke last.
  const pref = await store.get<{ id: string }>("instance", "bridge-preferred");
  if (pref?.id) {
    const chosen = online.find((s) => s.id === pref.id);
    if (chosen) return chosen;
  }
  return online[0];
}

export async function registerBridge(name: string, platform: string, os: string | undefined, workspaceRoot: string | undefined): Promise<BridgeSession> {
  const existing = (await bridgeSessions()).find((s) => s.name === name && s.platform === platform);
  const session: BridgeSession = {
    id: existing?.id || store.uid("brg_"),
    name: name || "machine",
    platform: platform || "unknown",
    os,
    tokenHash: BRIDGE_TOKEN_HASH,
    workspaceRoot,
    lastSeen: Date.now(),
    createdAt: existing?.createdAt || Date.now(),
  };
  await store.put("bridges", session.id, session);
  // The first machine that connects becomes the one the instance works with.
  const pref = await store.get<{ id: string }>("instance", "bridge-preferred");
  if (!pref?.id) await store.put("instance", "bridge-preferred", { id: session.id });
  log("info", "bridge", `Connector registered: ${session.name} (${session.platform})`);
  return session;
}

export async function touchBridge(id: string): Promise<void> {
  const s = await bridgeSession(id);
  if (!s) return;
  await store.put<BridgeSession>("bridges", id, { ...s, lastSeen: Date.now() });
}

/* ───────────── Jobs ───────────── */

export async function enqueueBridgeJob(sessionId: string, cmd: string, args: Record<string, unknown>): Promise<BridgeJob> {
  const job: BridgeJob = {
    id: store.uid("job_"),
    sessionId,
    cmd,
    args,
    status: "pending",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await store.put("bridge_jobs", job.id, job);
  return job;
}

/** The next job for a machine (or null). */
export async function nextBridgeJob(sessionId: string): Promise<BridgeJob | null> {
  const jobs = await store.list<BridgeJob>("bridge_jobs");
  return (
    jobs
      .filter((j) => j.sessionId === sessionId && (j.status === "pending" || j.status === "running"))
      .sort((a, b) => a.createdAt - b.createdAt)[0] || null
  );
}

export async function finishBridgeJob(id: string, result: unknown, error?: string): Promise<void> {
  const job = await store.get<BridgeJob>("bridge_jobs", id);
  if (!job) return;
  await store.put<BridgeJob>("bridge_jobs", id, { ...job, status: error ? "error" : "done", result, error, updatedAt: Date.now() });
  // Keep the queue small: finished jobs older than five minutes are dropped.
  const all = await store.list<BridgeJob>("bridge_jobs");
  const stale = all.filter((j) => (j.status === "done" || j.status === "error") && Date.now() - j.updatedAt > 300_000);
  for (const j of stale.slice(0, 50)) await store.del("bridge_jobs", j.id);
}

/**
 * Run a command on the connected machine and wait for the answer.
 * Throws a clear error when no machine is connected or when it stays silent.
 */
export async function runOnBridge<T = unknown>(sessionId: string, cmd: string, args: Record<string, unknown> = {}, timeoutMs = 60_000): Promise<T> {
  const job = await enqueueBridgeJob(sessionId, cmd, args);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    const cur = await store.get<BridgeJob>("bridge_jobs", job.id);
    if (!cur) continue;
    if (cur.status === "done") return cur.result as T;
    if (cur.status === "error") throw new Error(cur.error || "The local connector reported an error.");
  }
  await store.del("bridge_jobs", job.id);
  throw new Error("The local connector did not answer in time. Is it still running?");
}

/** Run a command on the machine that is currently connected. */
export async function runOnActiveBridge<T = unknown>(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 60_000): Promise<T> {
  const s = await activeBridge();
  if (!s) throw new Error("No local machine is connected. Start the Lumivane connector on your computer to use the workspace, the agent and the terminal.");
  return runOnBridge<T>(s.id, cmd, args, timeoutMs);
}

export function bridgeErrorMessage(e: unknown): string {
  return errMsg(e);
}
