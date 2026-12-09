/**
 * Runtime settings store.
 *
 * Priority / persistence layers:
 *  1. Postgres (`DATABASE_URL` — Neon or Supabase): writable everywhere, including Vercel & Netlify
 *  2. Local `DATA_DIR/settings.json`: writable on Docker / self-hosted servers
 *  3. Env-only (`TELEGRAM_CHANNELS`): read-only fallback
 */
import fs from "node:fs";
import path from "node:path";
import { dataDir, isDatabaseConfigured, telegramRawChannels } from "@/lib/env";
import { ensureSchema } from "@/lib/db";

interface StoredSettings {
  channels?: string[];
}

const g = globalThis as unknown as { __nbSettings?: StoredSettings };
const cached: StoredSettings = (g.__nbSettings ??= {});

function settingsFile(): string {
  return path.join(dataDir(), "settings.json");
}

function readStored(): StoredSettings {
  if (cached.channels) return cached;
  try {
    const raw = fs.readFileSync(settingsFile(), "utf8");
    const parsed = JSON.parse(raw) as StoredSettings;
    cached.channels = Array.isArray(parsed.channels) ? parsed.channels : [];
  } catch {
    cached.channels = [];
  }
  return cached;
}

export function isWritable(): boolean {
  if (isDatabaseConfigured()) return true;
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    const probe = path.join(dataDir(), ".probe");
    fs.writeFileSync(probe, "ok");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function mergeChannels(env: string[], stored: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const ch of [...env, ...stored]) {
    const key = ch.replace(/^@/, "").toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(ch);
    }
  }
  return out;
}

export function getChannels(): string[] {
  return mergeChannels(telegramRawChannels(), readStored().channels ?? []);
}

export async function getChannelsAsync(): Promise<string[]> {
  const env = telegramRawChannels();
  if (isDatabaseConfigured()) {
    try {
      const sql = await ensureSchema();
      if (sql) {
        const rows = await sql<{ channel: string }[]>`
          SELECT channel FROM nebula_channels ORDER BY created_at ASC
        `;
        return mergeChannels(env, rows.map((r) => r.channel));
      }
    } catch (err) {
      console.error("[nebula] DB getChannelsAsync failed, falling back:", err);
    }
  }
  return mergeChannels(env, readStored().channels ?? []);
}

export function addChannel(channel: string): boolean {
  if (!isWritable() || isDatabaseConfigured()) return false;
  const stored = readStored();
  stored.channels = stored.channels ?? [];
  const key = channel.replace(/^@/, "").toLowerCase();
  if (stored.channels.some((c) => c.replace(/^@/, "").toLowerCase() === key)) return true;
  stored.channels.push(channel);
  persist(stored);
  return true;
}

export async function addChannelAsync(channel: string): Promise<boolean> {
  if (isDatabaseConfigured()) {
    const sql = await ensureSchema();
    if (!sql) return false;
    const normalized = channel.trim().replace(/^@/, "");
    await sql`
      INSERT INTO nebula_channels (channel)
      VALUES (${normalized})
      ON CONFLICT (channel) DO NOTHING
    `;
    return true;
  }
  return addChannel(channel);
}

export function removeChannel(channel: string): boolean {
  if (!isWritable() || isDatabaseConfigured()) return false;
  const stored = readStored();
  stored.channels = (stored.channels ?? []).filter(
    (c) => c.replace(/^@/, "").toLowerCase() !== channel.replace(/^@/, "").toLowerCase()
  );
  persist(stored);
  return true;
}

export async function removeChannelAsync(channel: string): Promise<boolean> {
  if (isDatabaseConfigured()) {
    const sql = await ensureSchema();
    if (!sql) return false;
    const normalized = channel.trim().replace(/^@/, "");
    await sql`
      DELETE FROM nebula_channels
      WHERE LOWER(channel) = LOWER(${normalized})
    `;
    return true;
  }
  return removeChannel(channel);
}

function persist(s: StoredSettings): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2), "utf8");
}
