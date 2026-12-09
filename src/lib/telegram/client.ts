/**
 * Telegram MTProto client (teleproto) singleton.
 *
 * The client is cached on globalThis so warm server invocations / a long-lived
 * self-hosted process reuse a single MTProto connection instead of
 * handshaking on every request. Cold starts reconnect from the StringSession.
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

const isServerless = Boolean(process.env.VERCEL || process.env.NETLIFY);

export function getTelegramClient(): Promise<TelegramClient> {
  if (!isTelegramConfigured()) {
    return Promise.reject(new TelegramNotConfiguredError());
  }
  if (cache.client) return Promise.resolve(cache.client);
  if (cache.connecting) return cache.connecting;

  const apiId = Number(process.env.TELEGRAM_API_ID);
  const apiHash = process.env.TELEGRAM_API_HASH!.trim();
  const session = new StringSession(process.env.TELEGRAM_SESSION!.trim());

  cache.connecting = (async () => {
    // LogLevel is a string enum at runtime ("error"); its TS enum type isn't
    // re-exported by the package root, hence the cast.
    const logger = new Logger("error" as unknown as ConstructorParameters<typeof Logger>[0]);
    const client = new TelegramClient(session, apiId, apiHash, {
      connectionRetries: 3,
      retryDelay: 800,
      timeout: 12,
      baseLogger: logger,
      autoReconnect: !isServerless,
    });
    await client.connect();
    cache.client = client;
    return client;
  })();

  cache.connecting.catch(() => {
    cache.connecting = undefined;
  });

  return cache.connecting;
}

export function telegramCache(): Cache {
  return cache;
}
