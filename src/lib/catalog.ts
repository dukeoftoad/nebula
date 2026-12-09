/**
 * Catalog facade: routes catalog queries to TMDB or the demo fixtures.
 */
import type { MovieSummary, MovieDetail, HomeData } from "@/lib/types";
import { isDemoMode } from "@/lib/env";
import * as tmdb from "@/lib/tmdb/client";
import * as demo from "@/lib/demo/catalog";

export async function getHomeData(): Promise<HomeData> {
  if (isDemoMode()) {
    return { ...demo.getDemoHomeData(), demo: true };
  }
  try {
    return { ...(await tmdb.getHomeData()), demo: false };
  } catch (err) {
    console.error("[nebula] TMDB home data failed:", err);
    // Fall back to demo content so the TV still shows something useful.
    return { ...demo.getDemoHomeData(), demo: true };
  }
}

export async function getMovie(id: number): Promise<MovieDetail | null> {
  if (isDemoMode() || id >= 900000) {
    return demo.getDemoFilm(id);
  }
  try {
    return await tmdb.getMovie(id);
  } catch {
    return null;
  }
}

export async function searchMovies(
  query: string,
  page = 1
): Promise<{ items: MovieSummary[]; page: number; totalPages: number }> {
  if (isDemoMode()) {
    const items = demo.demoSearch(query);
    return { items, page: 1, totalPages: 1 };
  }
  try {
    return await tmdb.searchMovies(query, page);
  } catch {
    return { items: [], page, totalPages: 0 };
  }
}

export async function discoverByGenre(
  genreId: number,
  page = 1
): Promise<{ items: MovieSummary[]; page: number; totalPages: number }> {
  if (isDemoMode()) {
    return { items: demo.demoByGenre(genreId), page: 1, totalPages: 1 };
  }
  try {
    return await tmdb.discoverByGenre(genreId, page);
  } catch {
    return { items: [], page, totalPages: 0 };
  }
}
