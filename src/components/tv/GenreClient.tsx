"use client";

/** Paginated genre grid with a focusable Load-more button. */
import { useState } from "react";
import { CardGrid, LoadMoreButton } from "@/components/tv/Row";
import type { MovieSummary } from "@/lib/types";

export function GenreClient({
  genreId,
  genreName,
  initialItems,
  initialHasMore,
}: {
  genreId: number;
  genreName: string;
  initialItems: MovieSummary[];
  initialHasMore: boolean;
}) {
  const [items, setItems] = useState(initialItems);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(initialHasMore);

  async function loadMore() {
    if (loading || !hasMore) return;
    setLoading(true);
    try {
      const next = page + 1;
      const res = await fetch(`/api/catalog/genre/${genreId}?page=${next}`);
      const data = (await res.json()) as { items?: MovieSummary[]; totalPages?: number };
      const got = data.items ?? [];
      setItems((prev) => [...prev, ...got]);
      setPage(next);
      setHasMore(got.length > 0 && (data.totalPages ?? 1) > next);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="pb-16 pt-8">
      <h1 className="mb-6 px-[4vw] text-2xl font-black">{genreName}</h1>
      <CardGrid items={items} idPrefix="genre" />
      <LoadMoreButton id="genre-more" onClick={loadMore} loading={loading} done={!hasMore} />
    </div>
  );
}
