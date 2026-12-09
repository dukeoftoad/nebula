/**
 * Source discovery: maps a movie (TMDB or demo) to playable media sources.
 *
 * GET /api/sources?movieId=123&title=The%20Matrix&year=1999
 *
 * In real mode this searches the operator's Telegram channels; in demo mode
 * it returns the built-in test streams.
 */
import { json, guard } from "@/lib/api";
import { isDemoMode, isTelegramConfigured } from "@/lib/env";
import { getChannelsAsync } from "@/lib/settings";
import { findMovieSources } from "@/lib/telegram/discovery";
import { DEMO_FILMS } from "@/lib/demo/catalog";
import { signToken } from "@/lib/stream/tokens";
import type { MediaSource } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;

  const url = new URL(req.url);
  const movieId = Number(url.searchParams.get("movieId") ?? "");
  const title = (url.searchParams.get("title") ?? "").trim();
  const yearRaw = url.searchParams.get("year");
  const year = yearRaw && /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : null;

  // 1. Demo films always resolve to demo sources.
  const demoFilm = DEMO_FILMS.find((f) => f.id === movieId);
  if (demoFilm) {
    const sources: MediaSource[] = demoFilm.sources.map((s) => ({
      token: signToken({ k: "demo", url: s.url, name: s.label, size: s.sizeBytes }),
      label: s.label,
      quality: s.quality,
      codec: s.codec,
      sizeBytes: s.sizeBytes,
      channel: null,
      kind: "demo",
      fileName: s.label,
      note: s.note,
    }));
    return json({ sources });
  }

  // 2. Real mode: Telegram discovery.
  if (!isDemoMode()) {
    if (!isTelegramConfigured()) {
      return json({
        sources: [],
        note: "Telegram is not configured. Set TELEGRAM_API_ID / API_HASH / SESSION to stream from your channels.",
      });
    }
    if (!title) {
      return json({ sources: [], note: "Missing title" });
    }
    const channels = await getChannelsAsync();
    if (channels.length === 0) {
      return json({
        sources: [],
        note: "No channels configured. Add channels in Settings or TELEGRAM_CHANNELS.",
      });
    }
    try {
      const { sources, errors } = await findMovieSources(title, year);
      const note =
        sources.length === 0
          ? `No matching video found for “${title}”${errors.length ? ` (${errors.slice(0, 2).join("; ")})` : ""}`
          : errors.length
            ? `Some channels failed: ${errors.slice(0, 2).join("; ")}`
            : undefined;
      return json({ sources, note });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Discovery failed";
      return json({ sources: [], note: msg }, { status: 200 });
    }
  }

  // 3. Demo mode with a TMDB id: nothing to stream.
  return json({
    sources: [],
    note: "Demo Mode: only the built-in open movies are streamable. Add TMDB_API_KEY and Telegram credentials to unlock the full catalog.",
  });
}
