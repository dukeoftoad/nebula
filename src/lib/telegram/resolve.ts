/**
 * Resolves a signed stream token to a concrete, playable byte source:
 *  - "demo" payloads -> a remote test CDN URL (proxied with Range support)
 *  - "tg"   payloads -> a Telegram message, fetched fresh so the file
 *                      reference is always valid
 */
import { Api } from "teleproto";
import type { StreamPayload } from "@/lib/stream/tokens";
import { getTelegramClient, telegramCache } from "@/lib/telegram/client";
import { getEntity } from "@/lib/telegram/discovery";

const MESSAGE_TTL_MS = 45 * 1000;

export interface ResolvedSource {
  kind: "remote" | "telegram";
  /** Only for remote (demo) sources */
  url?: string;
  /** Only for telegram sources */
  message?: Api.Message;
  total: number;
  mime: string;
  fileName: string;
}

export class SourceUnavailableError extends Error {}

export async function resolveSource(payload: StreamPayload): Promise<ResolvedSource> {
  if (payload.k === "demo") {
    if (!payload.url || !/^https:\/\//.test(payload.url)) {
      throw new SourceUnavailableError("Invalid demo source URL");
    }
    return {
      kind: "remote",
      url: payload.url,
      total: payload.size,
      mime: "video/mp4",
      fileName: payload.name,
    };
  }

  if (!payload.ch || typeof payload.msg !== "number") {
    throw new SourceUnavailableError("Malformed telegram token");
  }

  const client = await getTelegramClient();
  const cacheKey = `${payload.ch}:${payload.msg}`;
  const cache = telegramCache();
  const hit = cache.messages?.get(cacheKey);

  let message: Api.Message;
  if (hit && hit.exp > Date.now()) {
    message = hit.message as Api.Message;
  } else {
    const entity = (await getEntity(payload.ch)) as Parameters<typeof client.getMessages>[0];
    const messages = await client.getMessages(entity, { ids: [payload.msg] });
    const m = messages[0];
    if (!m || !(m instanceof Api.Message)) {
      throw new SourceUnavailableError("Message not found in channel");
    }
    cache.messages?.set(cacheKey, { message: m, exp: Date.now() + MESSAGE_TTL_MS });
    message = m;
  }

  const media = message.media;
  if (!(media instanceof Api.MessageMediaDocument) || !(media.document instanceof Api.Document)) {
    throw new SourceUnavailableError("Message no longer contains a video document");
  }
  const doc = media.document;
  if (!(doc.mimeType ?? "").startsWith("video/")) {
    throw new SourceUnavailableError("Message does not contain a video file");
  }

  const size =
    typeof doc.size === "number" ? doc.size : Number(doc.size?.toString?.() ?? 0);

  return {
    kind: "telegram",
    message,
    total: size,
    mime: doc.mimeType ?? "video/mp4",
    fileName: payload.name,
  };
}
