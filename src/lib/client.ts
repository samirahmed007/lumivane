"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { LogEntry } from "./types";

/* ───────── logs store (client + server merged) ───────── */
interface LogState {
  items: LogEntry[];
  version: number;
}
const logState: LogState = { items: [], version: 0 };
const logSubs = new Set<() => void>();
let clientSeq = 1_000_000_000;
export const bus = typeof window !== "undefined" ? new EventTarget() : (null as unknown as EventTarget);

export function pushLogs(entries: LogEntry[]) {
  if (!entries.length) return;
  // De-duplicate by id (server restarts can replay ids) and keep the newest entries.
  const seen = new Set<number>();
  const merged = [...logState.items, ...entries].filter((e) => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    return true;
  });
  logState.items = merged.slice(-1200);
  logState.version++;
  logSubs.forEach((f) => f());
  if (entries.some((e) => e.level === "error")) bus?.dispatchEvent(new Event("log-error"));
}
export function clientLog(level: LogEntry["level"], source: string, message: string, detail?: string) {
  pushLogs([{ id: ++clientSeq, ts: Date.now(), level, source, message, detail }]);
}
export function clearLogState() {
  logState.items = [];
  logState.version++;
  logSubs.forEach((f) => f());
}
export function useLogs(): LogEntry[] {
  useSyncExternalStore(
    (cb) => {
      logSubs.add(cb);
      return () => logSubs.delete(cb);
    },
    () => logState.version,
    () => 0,
  );
  return logState.items;
}

/* ───────── toast ───────── */
export interface Toast {
  id: number;
  kind: "ok" | "err" | "info";
  text: string;
}
let toastId = 0;
export const toast = (text: string, kind: Toast["kind"] = "ok") => bus?.dispatchEvent(new CustomEvent("toast", { detail: { id: ++toastId, kind, text } }));

/* ───────── api ───────── */
export async function api<T = any>(path: string, init?: Omit<RequestInit, "body"> & { body?: unknown; silent?: boolean; raw?: boolean }): Promise<T> {
  const { body, silent, ...rest } = init || {};
  let res: Response;
  try {
    res = await fetch("/api" + path, {
      ...rest,
      headers: body instanceof FormData ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch (e) {
    const msg = `Network error calling ${path}: ${(e as Error).message}`;
    if (!silent) clientLog("error", "network", msg, "The server may be restarting or unreachable.");
    throw new Error(msg);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not json */
  }
  if (!res.ok) {
    const msg = json?.error || `HTTP ${res.status}`;
    if (!silent) clientLog("error", "api", `${init?.method || "GET"} ${path} → ${msg}`, text.slice(0, 2000));
    throw new Error(msg);
  }
  return json as T;
}

export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const reload = useCallback(
    async (silent = false) => {
      if (!path) return;
      if (!silent) setLoading(true);
      try {
        setData(await api<T>(path));
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [path, ...deps],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, setData, error, loading, reload };
}

/** Hand a composer draft to the Playground across a full page navigation (read it with `takePrefill`). */
export function stashPrefill(text: string) {
  try {
    localStorage.setItem("lmv:prefill", text);
  } catch { /* ignore */ }
}
export function takePrefill(): string | null {
  try {
    const t = localStorage.getItem("lmv:prefill");
    localStorage.removeItem("lmv:prefill");
    return t;
  } catch {
    return null;
  }
}

export function useLocal<T>(key: string, init: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(init);
  const loaded = useRef(false);
  useEffect(() => {
    try {
      const s = localStorage.getItem("lmv:" + key);
      if (s !== null) setV(JSON.parse(s));
    } catch { /* ignore */ }
    loaded.current = true;
  }, [key]);
  const set = useCallback(
    (n: T | ((p: T) => T)) => {
      setV((p) => {
        const nv = typeof n === "function" ? (n as (p: T) => T)(p) : n;
        try {
          localStorage.setItem("lmv:" + key, JSON.stringify(nv));
        } catch { /* ignore */ }
        return nv;
      });
    },
    [key],
  );
  return [v, set];
}

export function useIsMobile(bp = 768) {
  const [m, setM] = useState(false);
  useEffect(() => {
    const f = () => setM(window.innerWidth < bp);
    f();
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, [bp]);
  return m;
}

/** Drag-to-resize helper. axis x: width from left edge (invert=false) or right edge (invert=true). */
export function useResize(axis: "x" | "y", size: number, setSize: (n: number) => void, min: number, max: number, invert = false) {
  const [active, setActive] = useState(false);
  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const start = axis === "x" ? e.clientX : e.clientY;
    const s0 = size;
    setActive(true);
    const move = (ev: PointerEvent) => {
      const d = (axis === "x" ? ev.clientX : ev.clientY) - start;
      setSize(Math.max(min, Math.min(max, s0 + (invert ? -d : d))));
    };
    const up = () => {
      setActive(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.userSelect = "";
    };
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return { onDown, active };
}

export async function copyText(text: string, msg = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  toast(msg);
}

export function downloadBlob(name: string, data: BlobPart, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const timeAgo = (t: number) => {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");
