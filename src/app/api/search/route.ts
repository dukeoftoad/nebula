import { json, guard } from "@/lib/api";
import { searchMovies } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);

  if (!q) return json({ items: [], page: 1, totalPages: 0 });

  const result = await searchMovies(q, page);
  return json(result);
}
