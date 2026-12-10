/**
 * Generic user-account integration for Telegram movie search bots.
 * Search results are either actual documents or short-lived callback selections.
 */
import crypto from "node:crypto";
import { Api } from "teleproto";
import type { MediaSource } from "@/lib/types";
import { appSecret } from "@/lib/env";
import { getTelegramClient } from "@/lib/telegram/client";
import { getEntity } from "@/lib/telegram/discovery";
import { signToken } from "@/lib/stream/tokens";
import { parseFileName } from "@/lib/normalize";
import { getTelegramSearchBotAsync } from "@/lib/settings";

const SEARCH_WAIT_MS = 14_000;
const FILE_WAIT_MS = 28_000;
const POLL_MS = 700;
const RESULT_TTL_SEC = 5 * 60;

interface BotSelection {
  v: 1; bot: string; messageId: number; data: string; label: string; sizeBytes: number; exp: number;
}
interface BotDocument { messageId: number; name: string; size: number; mime: string; height: number | null; }
function delay(ms: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, ms)); }
function encode(value: Buffer | Uint8Array | string): string { return Buffer.from(value).toString("base64url"); }

function signSelection(payload: Omit<BotSelection, "v" | "exp">): string {
  const body = encode(JSON.stringify({ v: 1, ...payload, exp: Math.floor(Date.now() / 1000) + RESULT_TTL_SEC }));
  const signature = crypto.createHmac("sha256", appSecret()).update(body).digest("base64url");
  return body + "." + signature;
}
function verifySelection(token: string): BotSelection | null {
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const body = token.slice(0, dot);
  const received = Buffer.from(token.slice(dot + 1), "base64url");
  const expected = crypto.createHmac("sha256", appSecret()).update(body).digest();
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) return null;
  try {
    const value = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as BotSelection;
    if (value.v !== 1 || typeof value.bot !== "string" || !/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(value.bot) ||
      !Number.isInteger(value.messageId) || typeof value.data !== "string" || typeof value.exp !== "number" ||
      value.exp * 1000 < Date.now()) return null;
    return value;
  } catch { return null; }
}

function extractDocument(message: Api.Message): BotDocument | null {
  const media = message.media;
  if (!(media instanceof Api.MessageMediaDocument) || !(media.document instanceof Api.Document)) return null;
  const doc = media.document;
  let name = "telegram-video";
  let height: number | null = null;
  for (const attr of doc.attributes ?? []) {
    if (attr instanceof Api.DocumentAttributeFilename) name = attr.fileName;
    if (attr instanceof Api.DocumentAttributeVideo) height = attr.h ?? null;
  }
  const mime = doc.mimeType ?? "application/octet-stream";
  if (!mime.startsWith("video/") && !/\.(mp4|m4v|mkv|mov|webm|avi|mpeg|mpg)$/i.test(name)) return null;
  const size = typeof doc.size === "number" ? doc.size : Number(doc.size?.toString?.() ?? 0);
  if (!Number.isFinite(size) || size <= 0) return null;
  return { messageId: message.id, name, size, mime, height };
}
function qualityFromHeight(height: number | null, fallback: string): string {
  if (height == null) return fallback;
  if (height >= 2000) return "4K UHD";
  if (height >= 1400) return "1440p";
  if (height >= 1000) return "1080p";
  if (height >= 700) return "720p";
  return "SD";
}
function sourceFor(bot: string, doc: BotDocument): MediaSource {
  const parsed = parseFileName(doc.name);
  return {
    token: signToken({ k: "tg", ch: bot, msg: doc.messageId, name: doc.name, size: doc.size }),
    label: parsed.title || doc.name, quality: qualityFromHeight(doc.height, parsed.quality),
    codec: parsed.codec, sizeBytes: doc.size, channel: bot, kind: "tg", fileName: doc.name,
  };
}
function parseSize(text: string): number {
  const match = text.match(/\[?([\d,.]+)\s*(B|KB|MB|GB|TB)\]?/i);
  if (!match) return 0;
  const amount = Number(match[1].replace(/,/g, ""));
  const unit = match[2].toUpperCase();
  const factor = unit === "B" ? 1 : unit === "KB" ? 1024 : unit === "MB" ? 1024 ** 2 : unit === "GB" ? 1024 ** 3 : 1024 ** 4;
  return Number.isFinite(amount) ? Math.round(amount * factor) : 0;
}
function callbackData(button: unknown): { text: string; data: Buffer } | null {
  const b = button as {
    text?: string;
    data?: Buffer | Uint8Array;
    type?: { data?: Buffer | Uint8Array; className?: string };
  };
  const text = b.text?.trim() ?? "";
  if (!text) return null;
  // teleproto layer 229+ represents callbacks as KeyboardInlineButton.type.data.
  const typedData = b.type?.data;
  if (typedData && (Buffer.isBuffer(typedData) || typedData instanceof Uint8Array)) {
    return { text, data: Buffer.from(typedData) };
  }
  // Support older keyboard button payloads as well.
  if (b.data && (Buffer.isBuffer(b.data) || b.data instanceof Uint8Array)) {
    return { text, data: Buffer.from(b.data) };
  }
  return null;
}
function selectionsFromMessage(message: Api.Message, bot: string): MediaSource[] {
  const markup = (message as unknown as { replyMarkup?: { rows?: Array<{ buttons?: unknown[] }> } }).replyMarkup;
  if (!markup?.rows) return [];
  const sources: MediaSource[] = [];
  for (const row of markup.rows) {
    for (const rawButton of row.buttons ?? []) {
      const button = callbackData(rawButton);
      if (!button) continue;
      const label = button.text;
      if (/send all|trending|searches|^\s*\d+\s*\/\s*\d+\s*$/i.test(label)) continue;
      const hasVideoHint = /\.(mp4|m4v|mkv|mov|webm|avi|mpeg|mpg)\b/i.test(label) ||
        /\b(2160p|4k|1080p|720p|480p)\b/i.test(label) ||
        /\[?\d+(?:[.,]\d+)?\s*(?:MB|GB|TB)\]?/i.test(label);
      if (!hasVideoHint) continue;
      const parsed = parseFileName(label);
      const sizeBytes = parseSize(label);
      sources.push({
        token: signSelection({ bot, messageId: message.id, data: encode(button.data), label, sizeBytes }),
        label: parsed.title || label, quality: parsed.quality, codec: parsed.codec, sizeBytes,
        channel: bot, kind: "bot-result", fileName: label,
      });
    }
  }
  return sources;
}
async function recentIncoming(
  client: Awaited<ReturnType<typeof getTelegramClient>>,
  entity: unknown,
  afterId: number
): Promise<Api.Message[]> {
  const items = await client.getMessages(entity as Parameters<typeof client.getMessages>[0], { limit: 50 });
  return items
    .filter((item): item is Api.Message => item instanceof Api.Message && !item.out && item.id >= afterId)
    .sort((a, b) => a.id - b.id);
}

/** Sends the movie title as a normal message and collects the bot's complete first result batch. */
export async function searchWithTelegramBot(title: string): Promise<MediaSource[]> {
  const configuredBot = await getTelegramSearchBotAsync();
  if (!configuredBot) return [];
  const bot = configuredBot.replace(/^@/, "");
  const client = await getTelegramClient();
  const entity = await getEntity(bot);
  const sent = await client.sendMessage(entity as Parameters<typeof client.sendMessage>[0], { message: title });
  const deadline = Date.now() + SEARCH_WAIT_MS;
  const results = new Map<string, MediaSource>();
  let quietUntil = 0;

  while (Date.now() < deadline) {
    const messages = await recentIncoming(client, entity, sent.id);
    for (const message of messages) {
      const doc = extractDocument(message);
      if (doc) {
        const source = sourceFor(bot, doc);
        results.set("document:" + doc.messageId, source);
      }
      for (const source of selectionsFromMessage(message, bot)) {
        results.set(source.token, source);
      }
    }

    // Bots often send the text result and its quality buttons as separate
    // Telegram updates. Keep collecting briefly after the first useful reply.
    if (results.size > 0) {
      if (quietUntil === 0) quietUntil = Date.now() + 1800;
      if (Date.now() >= quietUntil) break;
    }
    await delay(POLL_MS);
  }

  if (results.size > 0) return [...results.values()].slice(0, 20);
  throw new Error("The Telegram search bot did not return a video or selectable result. Check its username and that your Telegram account has started it.");
}

/** Invokes a result button, then waits only for a newly delivered/edited video document. */
export async function selectTelegramBotResult(token: string): Promise<MediaSource> {
  const selection = verifySelection(token);
  if (!selection) throw new Error("This search result expired. Search for the movie again.");
  const client = await getTelegramClient();
  const entity = await getEntity(selection.bot);

  // Record documents already in the chat so a previous movie result can never
  // be mistaken for the file requested by this button.
  const before = await client.getMessages(entity as Parameters<typeof client.getMessages>[0], { limit: 50 });
  const existingDocuments = new Set<string>();
  for (const item of before) {
    if (!(item instanceof Api.Message)) continue;
    const doc = extractDocument(item);
    if (doc) {
      const media = item.media as Api.MessageMediaDocument;
      const documentId = media.document instanceof Api.Document ? media.document.id.toString() : "";
      existingDocuments.add(item.id + ":" + documentId);
    }
  }

  await client.invoke(new Api.messages.GetBotCallbackAnswer({
    peer: entity as never, msgId: selection.messageId, data: Buffer.from(selection.data, "base64url"),
  }));

  const deadline = Date.now() + FILE_WAIT_MS;
  while (Date.now() < deadline) {
    const items = await client.getMessages(entity as Parameters<typeof client.getMessages>[0], { limit: 50 });
    const candidates = items
      .filter((item): item is Api.Message => item instanceof Api.Message && !item.out && item.id >= selection.messageId)
      .sort((a, b) => b.id - a.id);
    for (const message of candidates) {
      const doc = extractDocument(message);
      if (!doc) continue;
      const media = message.media as Api.MessageMediaDocument;
      const documentId = media.document instanceof Api.Document ? media.document.id.toString() : "";
      if (!existingDocuments.has(message.id + ":" + documentId)) return sourceFor(selection.bot, doc);
    }
    await delay(POLL_MS);
  }
  throw new Error("The bot did not send a new video file after the result was selected. Try another result or check whether the bot requires an extra confirmation.");
}
