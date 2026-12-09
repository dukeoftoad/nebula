/**
 * Optional serverless-friendly Postgres client (Neon / Supabase / local Postgres).
 *
 * Activated automatically when DATABASE_URL (or POSTGRES_URL) is set.
 * Uses `prepare: false` so it works seamlessly with Supabase's PgBouncer
 * transaction pooler as well as Neon's pooled endpoints.
 */
import postgres, { type Sql } from "postgres";
import { databaseUrl } from "@/lib/env";

interface DbCache {
  sql?: Sql;
  schemaReady?: Promise<void>;
}

const g = globalThis as unknown as { __nbDb?: DbCache };
const cache: DbCache = (g.__nbDb ??= {});

export function dbProvider(): "neon" | "supabase" | "postgres" | null {
  const url = databaseUrl();
  if (!url) return null;
  const lower = url.toLowerCase();
  if (lower.includes("neon.tech")) return "neon";
  if (lower.includes("supabase.co") || lower.includes("supabase.com")) return "supabase";
  return "postgres";
}

export function getSql(): Sql | null {
  const url = databaseUrl();
  if (!url) return null;
  if (cache.sql) return cache.sql;

  const isLocal =
    url.includes("localhost") || url.includes("127.0.0.1") || url.includes("sslmode=disable");

  cache.sql = postgres(url, {
    ssl: isLocal ? false : "require",
    max: 3,
    idle_timeout: 20,
    connect_timeout: 8,
    prepare: false, // required for Supabase Transaction Pooler (port 6543)
  });

  return cache.sql;
}

export async function ensureSchema(): Promise<Sql | null> {
  const sql = getSql();
  if (!sql) return null;
  if (!cache.schemaReady) {
    cache.schemaReady = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS nebula_channels (
          channel TEXT PRIMARY KEY,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS nebula_resume (
          movie_id INTEGER PRIMARY KEY,
          title TEXT NOT NULL,
          poster TEXT,
          backdrop TEXT,
          position DOUBLE PRECISION NOT NULL DEFAULT 0,
          duration DOUBLE PRECISION NOT NULL DEFAULT 0,
          updated_at BIGINT NOT NULL
        )
      `;
      // Migration for tables created before the poster column existed
      await sql`ALTER TABLE nebula_resume ADD COLUMN IF NOT EXISTS poster TEXT`;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_nebula_resume_updated_at
        ON nebula_resume (updated_at DESC)
      `;
    })().catch((err) => {
      cache.schemaReady = undefined;
      throw err;
    });
  }
  await cache.schemaReady;
  return sql;
}
