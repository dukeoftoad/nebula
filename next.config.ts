import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Docker / self-host friendly output when DOCKER_BUILD=1; Vercel & Netlify use native adapters
  ...(process.env.DOCKER_BUILD === "1" ? { output: "standalone" as const } : {}),
  // Tailwind CSS v4 via the Turbopack loader (dev + build)
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    // TMDB image CDN (we use plain <img> tags, but keep this for next/image users)
    remotePatterns: [
      { protocol: "https", hostname: "image.tmdb.org" },
      { protocol: "https", hostname: "media.themoviedb.org" },
    ],
  },
};

export default nextConfig;
