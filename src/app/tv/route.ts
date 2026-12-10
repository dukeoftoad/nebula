import type { NextRequest } from "next/server";

/**
 * Stable entry point for the legacy-compatible TV client.
 * The actual UI is a static ES5 page under public/tv and does not load
 * the Next.js React runtime on the television.
 */
export function GET(request: NextRequest) {
  return Response.redirect(new URL("/tv/index.html", request.url), 307);
}
