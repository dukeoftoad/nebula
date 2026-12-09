"use client";

import Link from "next/link";
import { Focusable } from "@/components/tv/SpatialNav";

/** Brand + primary navigation. */
export function TopBar({ demo }: { demo: boolean }) {
  return (
    <header className="fixed top-0 left-0 right-0 z-50 backdrop-blur-card border-b border-white/5">
      <div className="mx-auto flex h-16 max-w-[1800px] items-center gap-8 px-[4vw]">
        <Link
          href="/"
          className="text-2xl font-black tracking-tight text-[var(--nb-accent)]"
          style={{ letterSpacing: "-0.02em" }}
        >
          NEBULA
        </Link>
        <nav className="flex items-center gap-2">
          <Focusable id="nav-home" className="rounded-md px-4 py-2 text-sm font-semibold text-white/90 hover:bg-white/10" autoFocus>
            Home
          </Focusable>
          <Focusable id="nav-search" className="rounded-md px-4 py-2 text-sm font-semibold text-white/90 hover:bg-white/10">
            Search
          </Focusable>
          <Focusable id="nav-settings" className="rounded-md px-4 py-2 text-sm font-semibold text-white/90 hover:bg-white/10">
            Settings
          </Focusable>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {demo && (
            <span className="badge badge-outline" title="Demo mode is active — add TMDB_API_KEY for the full catalog">
              DEMO MODE
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
