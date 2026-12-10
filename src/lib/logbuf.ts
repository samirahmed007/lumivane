import type { LogEntry } from "./types";

const g = globalThis as typeof globalThis & { __lmvLogs?: { seq: number; items: LogEntry[]; boot: number } };
const state = (g.__lmvLogs ??= { seq: 0, items: [], boot: Date.now() });

export function log(level: LogEntry["level"], source: string, message: string, detail?: unknown) {
  let d: string | undefined;
  if (detail !== undefined) {
    if (typeof detail === "string") d = detail;
    else if (detail instanceof Error) d = detail.stack || detail.message;
    else {
      try {
        d = JSON.stringify(detail, null, 2);
      } catch {
        d = String(detail);
      }
    }
  }
  // Ids are timestamp-based so they stay unique (and monotonic) across server
  // restarts — the Log panel merges server + client entries and React needs
  // unique keys.
  const e: LogEntry = { id: Date.now() * 1000 + (++state.seq % 1000), ts: Date.now(), level, source, message, detail: d?.slice(0, 6000) };
  state.items.push(e);
  if (state.items.length > 800) state.items.splice(0, state.items.length - 800);
  return e;
}

export function logsSince(since: number): LogEntry[] {
  return state.items.filter((x) => x.id > since);
}

export function clearLogs() {
  state.items.length = 0;
}

export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
