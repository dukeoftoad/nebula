import { json, guard } from "@/lib/api";
import { getHomeData } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;
  try {
    return json(await getHomeData());
  } catch (err) {
    console.error("[nebula] /api/catalog:", err);
    return json({ error: "Catalog unavailable" }, { status: 502 });
  }
}
