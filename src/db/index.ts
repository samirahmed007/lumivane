import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/**
 * Optional Postgres access for tooling (drizzle-kit, schema introspection).
 * Lumivane's own storage layer (src/lib/store.ts) works with or without a
 * database, so this module must never throw on import.
 */
const databaseUrl = process.env.DATABASE_URL;

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool: Pool | null = databaseUrl
  ? globalForDb.__arenaNextJsPostgresqlPool ??
    new Pool({
      connectionString: databaseUrl,
    })
  : null;

if (pool && process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = pool ? drizzle(pool) : null;
