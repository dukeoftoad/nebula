"use client";

import { useRouter } from "next/navigation";
import { Focusable } from "@/components/tv/SpatialNav";

/** Friendly fallback for an unknown or incomplete route. */
export default function NotFound() {
  const router = useRouter();
  return (
    <section className="mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center justify-center px-[6vw] py-16 text-center">
      <p className="mb-3 text-xs font-bold uppercase tracking-[0.22em] text-white/45">Nebula navigation</p>
      <h1 className="mb-3 text-3xl font-black md:text-5xl">We couldn’t find that page</h1>
      <p className="mb-8 max-w-xl text-sm leading-relaxed text-white/60">
        The address may be incomplete, or the movie or page may no longer be available. Head home and choose a title, or search the catalog.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Focusable
          id="not-found-home"
          autoFocus
          onClick={() => router.push("/")}
          className="rounded-md bg-white px-6 py-3 text-sm font-black text-black hover:bg-white/90"
        >
          Back to Home
        </Focusable>
        <Focusable
          id="not-found-search"
          onClick={() => router.push("/search")}
          className="rounded-md bg-white/15 px-6 py-3 text-sm font-bold text-white hover:bg-white/25"
        >
          Search Movies
        </Focusable>
      </div>
    </section>
  );
}
