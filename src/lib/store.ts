import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, ensureDirs } from "./paths";
import { log, errMsg } from "./logbuf";
import type { Settings } from "./types";

/* ──────────────────────────────────────────────────────────────
   Storage layer.

   Lumivane runs in two modes:
     • Postgres  — used automatically when DATABASE_URL is set and reachable.
     • Embedded  — a zero-dependency, crash-safe JSON document store on disk
                   (default). Keeps the app fully functional with no database.

   Both backends expose the same tiny document API used by the whole app.
   ────────────────────────────────────────────────────────────── */

export interface Backend {
  readonly kind: "postgres" | "embedded";
  list<T>(col: string): Promise<T[]>;
  get<T>(col: string, id: string): Promise<T | null>;
  put<T>(col: string, id: string, data: T): Promise<T>;
  del(col: string, id: string): Promise<void>;
  count(col: string): Promise<number>;
  ping(): Promise<boolean>;
}

/* ───────────── Embedded file backend ───────────── */
interface Rec {
  id: string;
  data: unknown;
  updatedAt: number;
}
const storeDir = path.join(DATA_DIR, "store");

function fileFor(col: string) {
  return path.join(storeDir, `${col.replace(/[^a-z0-9_-]/gi, "_")}.json`);
}
/**
 * The records of a collection.
 *
 * A missing file is an empty collection. A file that cannot be read (locked,
 * a broken disk) is an error — never an empty collection, because the next
 * write would then throw away every record of the collection.
 */
function readCol(col: string): Rec[] {
  const f = fileFor(col);
  let raw: string;
  try {
    raw = fs.readFileSync(f, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return [];
    throw e;
  }
  try {
    const j = JSON.parse(raw);
    return Array.isArray(j) ? j : [];
  } catch (e) {
    // The file is broken: keep it as a copy and start with an empty collection.
    try {
      fs.renameSync(f, `${f}.broken-${Date.now()}`);
      log("error", "store", `The collection ${col} was broken — a copy was kept, the collection starts empty`, errMsg(e));
    } catch {
      log("error", "store", `The collection ${col} is broken`, errMsg(e));
    }
    return [];
  }
}
function writeCol(col: string, recs: Rec[]) {
  ensureDirs();
  fs.mkdirSync(storeDir, { recursive: true });
  const f = fileFor(col);
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(recs), "utf8");
  try {
    fs.renameSync(tmp, f); // atomic replace — survives crashes
  } catch (e) {
    // Windows can refuse the replace when the file is open somewhere else.
    fs.copyFileSync(tmp, f);
    fs.rmSync(tmp, { force: true });
    if (e) log("warn", "store", `The collection ${col} was written with a copy`, errMsg(e));
  }
}

/**
 * One write at a time per collection.
 *
 * Reading, changing and writing back is a single step — without the lock two
 * requests that write at the same time would throw away the change of the
 * other one.
 */
const colLocks = new Map<string, Promise<unknown>>();
function withColLock<T>(col: string, fn: () => T): Promise<T> {
  const prev = colLocks.get(col) || Promise.resolve();
  const run = prev.then(fn, fn);
  colLocks.set(
    col,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

const embedded: Backend = {
  kind: "embedded",
  async list<T>(col: string) {
    return readCol(col)
      .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
      .map((r) => r.data as T);
  },
  async get<T>(col: string, id: string) {
    const r = readCol(col).find((x) => x.id === id);
    return r ? (r.data as T) : null;
  },
  async put<T>(col: string, id: string, data: T) {
    return withColLock(col, () => {
      const recs = readCol(col);
      const at = Date.now();
      const i = recs.findIndex((x) => x.id === id);
      if (i >= 0) recs[i] = { id, data, updatedAt: at };
      else recs.push({ id, data, updatedAt: at });
      writeCol(col, recs);
      return data;
    });
  },
  async del(col: string, id: string) {
    return withColLock(col, () => {
      writeCol(
        col,
        readCol(col).filter((x) => x.id !== id),
      );
    });
  },
  async count(col: string) {
    return readCol(col).length;
  },
  async ping() {
    try {
      ensureDirs();
      fs.mkdirSync(storeDir, { recursive: true });
      return true;
    } catch {
      return false;
    }
  },
};

/* ───────────── Postgres backend ───────────── */
async function postgresBackend(url: string): Promise<Backend | null> {
  try {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 8, connectionTimeoutMillis: 4000 });
    await pool.query("select 1");
    await pool.query(
      `CREATE TABLE IF NOT EXISTS records (
        collection text NOT NULL,
        id text NOT NULL,
        data jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (collection, id)
      )`,
    );
    return {
      kind: "postgres",
      async list<T>(col: string) {
        const r = await pool.query("select data from records where collection=$1 order by updated_at desc, id", [col]);
        return r.rows.map((x) => x.data as T);
      },
      async get<T>(col: string, id: string) {
        const r = await pool.query("select data from records where collection=$1 and id=$2", [col, id]);
        return r.rows[0] ? (r.rows[0].data as T) : null;
      },
      async put<T>(col: string, id: string, data: T) {
        await pool.query(
          `insert into records(collection,id,data,updated_at) values($1,$2,$3::jsonb,now())
           on conflict (collection,id) do update set data=excluded.data, updated_at=now()`,
          [col, id, JSON.stringify(data)],
        );
        return data;
      },
      async del(col: string, id: string) {
        await pool.query("delete from records where collection=$1 and id=$2", [col, id]);
      },
      async count(col: string) {
        const r = await pool.query("select count(*)::int as c from records where collection=$1", [col]);
        return r.rows[0].c as number;
      },
      async ping() {
        await pool.query("select 1");
        return true;
      },
    };
  } catch (e) {
    log("warn", "store", `PostgreSQL unavailable — using the embedded document store`, errMsg(e));
    return null;
  }
}

/* ───────────── Backend selection ───────────── */
let backendPromise: Promise<Backend> | null = null;

async function initBackend(): Promise<Backend> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pg = await postgresBackend(url);
    if (pg) {
      log("info", "store", "Storage: PostgreSQL");
      return pg;
    }
  }
  ensureDirs();
  log("info", "store", `Storage: embedded document store (${storeDir})`);
  return embedded;
}

function be(): Promise<Backend> {
  if (!backendPromise) backendPromise = initBackend();
  return backendPromise;
}

export async function list<T>(col: string): Promise<T[]> {
  return (await be()).list<T>(col);
}
export async function get<T>(col: string, id: string): Promise<T | null> {
  return (await be()).get<T>(col, id);
}
export async function put<T>(col: string, id: string, data: T): Promise<T> {
  return (await be()).put<T>(col, id, data);
}
export async function del(col: string, id: string) {
  return (await be()).del(col, id);
}
export async function count(col: string): Promise<number> {
  return (await be()).count(col);
}

/** Health probe used by the About page and /api/health. */
export async function ping(): Promise<{ ok: boolean; backend: string; error?: string }> {
  try {
    const b = await be();
    await b.ping();
    return { ok: true, backend: b.kind };
  } catch (e) {
    return { ok: false, backend: "unknown", error: errMsg(e) };
  }
}

export const DEFAULT_SETTINGS: Settings = {
  defaultRef: "auto",
  chain: [],
  retries: 1,
  autoApproveEdits: false,
  editApprovalTimeoutSec: 45,
  contextWindow: 32000,
  compactThreshold: 0.7,
  maxOutputTokens: 8192,
  maxIterations: 400,
  gatewayRequireAuth: true,
  gatewayUnknownModel: "default",
  systemPrompt: "",
  ttsRate: 1,
  voiceLang: "auto",
  idleTimeoutSec: 120,
  searchEnabled: true,
};

export async function getSettings(): Promise<Settings> {
  const s = await get<Partial<Settings>>("settings", "main");
  return { ...DEFAULT_SETTINGS, ...(s || {}) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const cur = await getSettings();
  const next = { ...cur, ...patch };
  await put("settings", "main", next);
  return next;
}

export function uid(prefix = ""): string {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
