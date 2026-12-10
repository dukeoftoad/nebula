/**
 * Telegram MTProto client (teleproto) singleton.
 *
 * Warm Vercel instances can outlive their Telegram socket. Always verify the
 * cached transport before returning it, reconnect stale instances, and let
 * teleproto recover from drops during long searches and media downloads.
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

interface Cache {
  client?: TelegramClient;
  connecting?: Promise<TelegramClient>;
  entities?: Map<string, { entity: unknown; exp: number }>;
  messages?: Map<string, { message: unknown; exp: number }>;
}

const g = globalThis as unknown as { __nbTg?: Cache };
const cache: Cache = (g.__nbTg ??= { entities: new Map(), messages: new Map() });

function createClient(): TelegramClient {
  const apiId = Number(process.env.TELEGRAM_API_ID);
  const apiHash = process.env.TELEGRAM_API_HASH!.trim();
  const session = new StringSession(process.env.TELEGRAM_SESSION!.trim());
  const logger = new Logger("error" as unknown as ConstructorParameters<typeof Logger>[0]);

  return new TelegramClient(session, apiId, apiHash, {
    connectionRetries: 5,
    reconnectRetries: 10,
    retryDelay: 1000,
    timeout: 20,
    baseLogger: logger,
    // Keep reconnect enabled on Vercel too. API routes can outlive idle sockets.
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

      try {
        await existing.disconnect();
      } catch {
        // The stale transport may already be disposed.
      }
      cache.client = undefined;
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
