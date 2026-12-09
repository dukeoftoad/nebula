"use client";

/**
 * Search page: text input (TV on-screen keyboard opens automatically when the
 * input is focused via the Magic Remote) + debounced results grid.
 */
import { useEffect, useRef, useState } from "react";
import { CardGrid } from "@/components/tv/Row";
import { useNav } from "@/components/tv/SpatialNav";
import type { MovieSummary } from "@/lib/types";

export function SearchClient({ genres }: { genres: { id: number; name: string }[] }) {
  const nav = useNav();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MovieSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    const q = query.trim();
    debounce.current = setTimeout(async () => {
      if (!q) {
        setResults([]);
        setBusy(false);
        return;
      }
      setBusy(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        const data = (await res.json()) as { items?: MovieSummary[] };
        setResults(data.items ?? []);
      } catch {
        setResults([]);
      } finally {
        setBusy(false);
      }
    }, q ? 450 : 0);
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [query]);

  const searching = query.trim().length > 0;

  return (
    <div className="pb-16 pt-8">
      <h1 className="mb-6 px-[4vw] text-2xl font-black">Search</h1>

      <div className="mb-8 px-[4vw]">
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => nav.setSuspended(true)}
          onBlur={() => nav.setSuspended(false)}
          placeholder="Type a movie title…"
          className="w-full max-w-xl rounded-lg border border-white/15 bg-[var(--nb-surface)] px-5 py-4 text-lg font-semibold text-white outline-none placeholder:text-white/30 focus:border-white/40"
          autoComplete="off"
          inputMode="text"
        />
        <p className="mt-2 text-xs text-white/40">
          Tip: focus this field and use the Magic Remote keyboard, or type on a connected keyboard.
        </p>
      </div>

      {searching ? (
        busy ? (
          <div className="spinner mx-auto mt-10" />
        ) : results.length > 0 ? (
          <CardGrid items={results} idPrefix="search" />
        ) : (
          <p className="px-[4vw] text-sm text-white/50">
            No results for “{query}”.
          </p>
        )
      ) : (
        <div>
          <h2 className="mb-3 px-[4vw] text-lg font-bold text-white/95">Browse by genre</h2>
          <div className="flex flex-wrap gap-3 px-[4vw]">
            {genres.map((g) => (
              <a
                key={g.id}
                href={`/genre/${g.id}?name=${encodeURIComponent(g.name)}`}
                className="rounded-md bg-white/10 px-6 py-3 text-sm font-bold text-white/85 hover:bg-[var(--nb-accent)]"
              >
                {g.name}
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
