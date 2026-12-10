/**
 * Resolves a catalog movie into playable Telegram and demo media sources.
 */
import { json, guard } from "@/lib/api";
import { isDemoMode, isTelegramConfigured } from "@/lib/env";
import { getChannelsAsync, getTelegramSearchBotAsync } from "@/lib/settings";
import { findMovieSources } from "@/lib/telegram/discovery";
import { searchWithTelegramBot } from "@/lib/telegram/bot-search";
import { DEMO_FILMS } from "@/lib/demo/catalog";
import { signToken } from "@/lib/stream/tokens";
import type { MediaSource } from "@/lib/types";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const url = new URL(req.url);
  const movieId = Number(url.searchParams.get("movieId") ?? "");
  const title = (url.searchParams.get("title") ?? "").trim();
  const yearRaw = url.searchParams.get("year");
  const year = yearRaw && /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : null;
  const demoFilm = DEMO_FILMS.find((f) => f.id === movieId);
  if (demoFilm) {
    const sources: MediaSource[] = demoFilm.sources.map((s) => ({
      token: signToken({ k: "demo", url: s.url, name: s.label, size: s.sizeBytes }),
      label: s.label, quality: s.quality, codec: s.codec, sizeBytes: s.sizeBytes,
      channel: null, kind: "demo", fileName: s.label, note: s.note,
    }));
    return json({ sources });
  }
  if (isDemoMode()) {
    return json({ sources: [], note: "Demo Mode: only the built-in open movies are streamable. Configure TMDB and Telegram to enable your own sources." });
  }
  if (!title) return json({ sources: [], note: "Missing movie title." });
  if (!isTelegramConfigured()) {
    return json({ sources: [], note: "Telegram is not configured. Set TELEGRAM_API_ID, TELEGRAM_API_HASH and TELEGRAM_SESSION." });
  }
  const [channels, searchBot] = await Promise.all([getChannelsAsync(), getTelegramSearchBotAsync()]);
  if (channels.length === 0 && !searchBot) {
    return json({ sources: [], note: "No Telegram sources configured. Add channels or configure a Telegram search bot in Settings." });
  }
  const jobs: Promise<{ sources: MediaSource[]; error?: string }>[] = [];
  if (channels.length) {
    jobs.push(
      findMovieSources(title, year)
        .then((result) => ({
          sources: result.sources,
          error: result.errors.length ? result.errors.slice(0, 2).join("; ") : undefined,
        }))
        .catch((err) => ({ sources: [], error: err instanceof Error ? err.message : "Channel search failed." }))
    );
  }
  if (searchBot) {
    const botQuery = year ? \`\${title} \${year}\` : title;
    jobs.push(
      searchWithTelegramBot(botQuery)
        .then((sources) => ({ sources }))
        .catch((err) => ({ sources: [], error: err instanceof Error ? err.message : "Telegram bot search failed." }))
    );
  }
  const settled = await Promise.all(jobs);
  const sources = settled.flatMap((item) => item.sources);
  const errors = settled.flatMap((item) => item.error ? [item.error] : []);
  const note = sources.length
    ? errors.length ? "Some Telegram sources could not be searched: " + errors.slice(0, 2).join("; ") : undefined
    : errors.length ? errors.slice(0, 2).join("; ") : "No matching video found.";
  return json({ sources, note });
}
