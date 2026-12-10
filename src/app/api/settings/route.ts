import { NextRequest } from "next/server";
import { json, guard } from "@/lib/api";
import {
  addChannelAsync,
  removeChannelAsync,
  getChannelsAsync,
  isWritable,
} from "@/lib/settings";
import {
  isDemoMode,
  isTelegramConfigured,
  isTmdbConfigured,
  isDatabaseConfigured,
  appName,
  telegramRawChannels,
} from "@/lib/env";
import { dbProvider } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const blocked = guard(req);
  if (blocked) return blocked;

  const storage = isDatabaseConfigured()
    ? dbProvider() ?? "postgres"
    : isWritable()
      ? "file"
      : "readonly";

  return json({
    app: appName(),
    mode: isDemoMode() ? "demo" : "tmdb",
    tmdbConfigured: isTmdbConfigured(),
    telegramConfigured: isTelegramConfigured(),
    databaseConfigured: isDatabaseConfigured(),
    storage,
    channels: await getChannelsAsync(),
    environmentChannels: telegramRawChannels(),
    canPersist: isWritable(),
  });
}

export async function POST(req: NextRequest) {
  const blocked = guard(req);
  if (blocked) return blocked;

  let body: { action?: string; channel?: string };
  try {
    body = (await req.json()) as { action?: string; channel?: string };
  } catch {
    return json({ error: "Invalid body" }, { status: 400 });
  }

  const channel = (body.channel ?? "").trim().replace(/^@/, "");
  if (!/^[\w.\-]{3,64}$/.test(channel) && !/^-?\d+$/.test(channel)) {
    return json({ error: "Invalid channel name" }, { status: 400 });
  }

  if (body.action === "add") {
    try {
      const ok = await addChannelAsync(channel);
      return ok
        ? json({ channels: await getChannelsAsync() })
        : json(
            {
              error:
                "Settings are read-only on this host (set DATABASE_URL or TELEGRAM_CHANNELS env)",
            },
            { status: 501 }
          );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save channel";
      return json({ error: msg }, { status: 500 });
    }
  }
  if (body.action === "remove") {
    try {
      const ok = await removeChannelAsync(channel);
      return ok
        ? json({ channels: await getChannelsAsync() })
        : json({ error: "Settings are read-only on this host" }, { status: 501 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to remove channel";
      return json({ error: msg }, { status: 500 });
    }
  }
  return json({ error: "Unknown action" }, { status: 400 });
}
