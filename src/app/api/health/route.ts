import { json, guard } from "@/lib/api";
import {
  appName,
  isDemoMode,
  isTmdbConfigured,
  isTelegramConfigured,
  isDatabaseConfigured,
  streamChunkBytes,
} from "@/lib/env";
import { getChannelsAsync } from "@/lib/settings";
import { ensureSchema, dbProvider } from "@/lib/db";
import { getTelegramClient } from "@/lib/telegram/client";

export const dynamic = "force-dynamic";

interface ProbeResult {
  configured: boolean;
  ok: boolean;
  detail?: string;
}

async function probeTmdb(): Promise<ProbeResult> {
  const key = process.env.TMDB_API_KEY?.trim();
  if (!key) return { configured: false, ok: false, detail: "TMDB_API_KEY not set" };
  try {
    const res = await fetch(
      `https://api.themoviedb.org/3/configuration?api_key=${encodeURIComponent(key)}`,
      { signal: AbortSignal.timeout(5000), cache: "no-store" }
    );
    if (!res.ok) {
      return { configured: true, ok: false, detail: `HTTP ${res.status}` };
    }
    return { configured: true, ok: true, detail: "API key valid" };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      detail: err instanceof Error ? err.message : "Request failed",
    };
  }
}

async function probeTelegram(): Promise<ProbeResult> {
  if (!isTelegramConfigured()) {
    return {
      configured: false,
      ok: false,
      detail: "TELEGRAM_API_ID / API_HASH / SESSION not set",
    };
  }
  try {
    const client = await getTelegramClient();
    const authorized = await client.isUserAuthorized();
    return authorized
      ? { configured: true, ok: true, detail: "Session authorized" }
      : { configured: true, ok: false, detail: "Session not authorized" };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      detail: err instanceof Error ? err.message : "Connection failed",
    };
  }
}

async function probeDatabase(): Promise<ProbeResult> {
  if (!isDatabaseConfigured()) {
    return { configured: false, ok: false, detail: "DATABASE_URL not set" };
  }
  try {
    const sql = await ensureSchema();
    if (!sql) return { configured: false, ok: false, detail: "No client" };
    await sql`SELECT 1`;
    return {
      configured: true,
      ok: true,
      detail: `Connected (${dbProvider() ?? "postgres"})`,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      detail: err instanceof Error ? err.message : "Connection failed",
    };
  }
}

export async function GET(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;

  const url = new URL(req.url);
  const probe = url.searchParams.get("probe") === "1";

  const channels = await getChannelsAsync();
  const base = {
    ok: true,
    app: appName(),
    mode: isDemoMode() ? "demo" : "tmdb",
    tmdb: isTmdbConfigured(),
    telegram: isTelegramConfigured(),
    database: isDatabaseConfigured(),
    databaseProvider: dbProvider(),
    channels,
    streamChunkBytes: streamChunkBytes(),
  };

  if (!probe) {
    return json(base);
  }

  const [tmdb, telegram, database] = await Promise.all([
    probeTmdb(),
    probeTelegram(),
    probeDatabase(),
  ]);

  return json({
    ...base,
    probes: { tmdb, telegram, database },
  });
}
