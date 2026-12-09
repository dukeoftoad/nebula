/**
 * Typed, validated access to environment configuration.
 * Everything degrades gracefully: missing TMDB key -> demo mode,
 * missing Telegram credentials -> streaming disabled with clear UI hints,
 * missing DATABASE_URL -> falls back to local file/localStorage.
 */

export function appName(): string {
  return process.env.APP_NAME?.trim() || "Nebula";
}

export function appSecret(): string {
  const s = process.env.APP_SECRET?.trim();
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === "production" && !s) {
    // Don't crash a home-LAN deployment, but make the weakness visible in logs.
    console.warn(
      "[nebula] APP_SECRET is not set — using an insecure default. Set it to `openssl rand -hex 32`."
    );
  }
  return s || "nebula-insecure-dev-secret-change-me";
}

export function isDemoMode(): boolean {
  const mode = (process.env.DEMO_MODE ?? "auto").trim().toLowerCase();
  if (mode === "on") return true;
  if (mode === "off") return false;
  return !process.env.TMDB_API_KEY?.trim();
}

export function isTmdbConfigured(): boolean {
  return Boolean(process.env.TMDB_API_KEY?.trim());
}

export function isTelegramConfigured(): boolean {
  return Boolean(
    process.env.TELEGRAM_API_ID?.trim() &&
      process.env.TELEGRAM_API_HASH?.trim() &&
      process.env.TELEGRAM_SESSION?.trim()
  );
}

export function databaseUrl(): string | null {
  const url =
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    "";
  return url || null;
}

export function isDatabaseConfigured(): boolean {
  return databaseUrl() !== null;
}

export function telegramRawChannels(): string[] {
  return (process.env.TELEGRAM_CHANNELS ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
}

export function tmdbLanguage(): string {
  return process.env.TMDB_LANGUAGE?.trim() || "en-US";
}

/** Max bytes a single HTTP range response may serve (bytes). */
export function streamChunkBytes(): number {
  const mb = Number(process.env.STREAM_CHUNK_MB ?? "16");
  const clamped = Number.isFinite(mb) ? Math.min(128, Math.max(1, mb)) : 16;
  return Math.floor(clamped * 1024 * 1024);
}

/** MTProto part size in bytes. */
export function streamPartBytes(): number {
  const kb = Number(process.env.STREAM_PART_KB ?? "512");
  const clamped = Number.isFinite(kb) ? Math.min(1024, Math.max(64, kb)) : 512;
  return clamped * 1024;
}

export function rateLimits(): { api: number; stream: number } {
  const api = Number(process.env.RATE_LIMIT_API ?? "120");
  const stream = Number(process.env.RATE_LIMIT_STREAM ?? "240");
  return {
    api: Number.isFinite(api) ? api : 120,
    stream: Number.isFinite(stream) ? stream : 240,
  };
}

export function dataDir(): string {
  return process.env.DATA_DIR?.trim() || "./data";
}

export function appPin(): string | null {
  const pin = process.env.APP_PIN?.trim() ?? "";
  return /^\d{4,8}$/.test(pin) ? pin : null;
}
