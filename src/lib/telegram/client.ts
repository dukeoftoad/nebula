/**
 * Telegram MTProto client (teleproto) singleton.
 *
 * Warm Vercel instances can outlive their Telegram socket. Always verify the
 * cached transport before returning it, reconnect stale instances, serialize
 * discovery RPCs to avoid concurrent-session invalidation, and clear poisoned
 * clients immediately when Telegram revokes or drops a session.
 */
import { TelegramClient } from "teleproto";
import { StringSession } from "teleproto/sessions";
import { Logger } from "teleproto/extensions";
import { isTelegramConfigured } from "@/lib/env";

export class TelegramNotConfiguredError extends Error {
  constructor() {
    super(
      "Telegram is not configured. Set TELEGRAM_API_ID, TELEGRAM_API_HASH and TELEGRAM_SESSION."
    );
    this.name = "TelegramNotConfiguredError";
  }
}

interface CachedSources {
  sources: unknown[];
  note?: string;
  exp: number;
}

interface Cache {
  client?: TelegramClient;
  connecting?: Promise<TelegramClient>;
  rpcQueue?: Promise<unknown>;
  entities?: Map<string, { entity: unknown; exp: number }>;
  messages?: Map<string, { message: unknown; exp: number }>;
  sources?: Map<string, CachedSources>;
  mkvHeaders?: Map<string, { hdrEnd: number; buf: Uint8Array; exp: number }>;
}

const g = globalThis as unknown as { __nbTg?: Cache };
const cache: Cache = (g.__nbTg ??= {
  entities: new Map(),
  messages: new Map(),
  sources: new Map(),
  mkvHeaders: new Map(),
});

export function isSessionInvalidatedError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  return (
    msg.includes("concurrent usage") ||
    msg.includes("invalidated by the server") ||
    msg.includes("auth_key_unregistered") ||
    msg.includes("session_revoked") ||
    msg.includes("session_expired") ||
    msg.includes("user_deactivated")
  );
}

export function formatTelegramError(err: unknown): string {
  if (isSessionInvalidatedError(err)) {
    return (
      "Telegram invalidated this session because the same TELEGRAM_SESSION was used " +
      "concurrently from multiple connections. Generate a fresh TELEGRAM_SESSION with " +
      "`npm run session`, update your environment variable, and redeploy."
    );
  }
  return err instanceof Error ? err.message : String(err ?? "Telegram request failed.");
}

export async function resetTelegramClient(): Promise<void> {
  const existing = cache.client;
  cache.client = undefined;
  cache.entities?.clear();
  cache.messages?.clear();
  if (existing) {
    try {
      await existing.disconnect();
    } catch {
      // Transport may already be closed.
    }
  }
}

/**
 * Serialize high-level Telegram RPC jobs (discovery / bot search) on this instance
 * so parallel requests do not race InvokeWithLayer or open duplicate connections.
 */
export function withTelegramLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = cache.rpcQueue ?? Promise.resolve();
  const next = prev.then(fn, fn);
  cache.rpcQueue = next.catch(() => undefined);
  return next;
}

function createClient(): TelegramClient {
  const apiId = Number(process.env.TELEGRAM_API_ID);
  const apiHash = process.env.TELEGRAM_API_HASH!.trim();
  const session = new StringSession(process.env.TELEGRAM_SESSION!.trim());
  const logger = new Logger("error" as unknown as ConstructorParameters<typeof Logger>[0]);

  return new TelegramClient(session, apiId, apiHash, {
    connectionRetries: 4,
    reconnectRetries: 6,
    retryDelay: 1000,
    timeout: 20,
    baseLogger: logger,
    autoReconnect: true,
    downloadRetries: 5,
  });
}

export function getTelegramClient(): Promise<TelegramClient> {
  if (!isTelegramConfigured()) {
    return Promise.reject(new TelegramNotConfiguredError());
  }
  if (cache.connecting) return cache.connecting;

  const pending = (async () => {
    if (cache.client) {
      const existing = cache.client;
      if (existing.connected) return existing;

      try {
        const reconnected = await existing.connect();
        if (reconnected && existing.connected) return existing;
      } catch (err) {
        console.warn(
          "[nebula] Telegram transport reconnect failed; creating a fresh client:",
          err instanceof Error ? err.message : String(err)
        );
      }

      await resetTelegramClient();
    }

    const client = createClient();
    const connected = await client.connect();
    if (!connected || !client.connected) {
      try {
        await client.disconnect();
      } catch {
        // Preserve the connection failure as the useful error.
      }
      throw new Error("Could not establish a Telegram connection. Please retry.");
    }

    cache.client = client;
    return client;
  })();

  cache.connecting = pending;
  pending.finally(() => {
    if (cache.connecting === pending) cache.connecting = undefined;
  }).catch(() => {
    // The caller receives the original rejection.
  });

  return pending;
}

export function telegramCache(): Cache {
  return cache;
}
