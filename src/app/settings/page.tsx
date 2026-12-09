"use client";

/** Settings page: system status, live API key diagnostics, and channel management. */
import { useEffect, useState } from "react";
import { Focusable } from "@/components/tv/SpatialNav";

interface SettingsData {
  app: string;
  mode: "demo" | "tmdb";
  tmdbConfigured: boolean;
  telegramConfigured: boolean;
  databaseConfigured: boolean;
  storage: "neon" | "supabase" | "postgres" | "file" | "readonly";
  channels: string[];
  canPersist: boolean;
}

interface ProbeResult {
  configured: boolean;
  ok: boolean;
  detail?: string;
}

interface ProbeResponse {
  probes?: {
    tmdb: ProbeResult;
    telegram: ProbeResult;
    database: ProbeResult;
  };
}

export default function SettingsPage() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [newChannel, setNewChannel] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [probes, setProbes] = useState<ProbeResponse["probes"] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (d && !cancelled) setData(d as SettingsData);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function runProbes() {
    setProbing(true);
    try {
      const res = await fetch("/api/health?probe=1", { cache: "no-store" });
      if (res.ok) {
        const body = (await res.json()) as ProbeResponse;
        setProbes(body.probes ?? null);
      }
    } finally {
      setProbing(false);
    }
  }

  async function mutate(action: "add" | "remove", channel: string) {
    setMessage(null);
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, channel }),
    });
    const body = (await res.json().catch(() => ({}))) as { channels?: string[]; error?: string };
    if (!res.ok) {
      setMessage(body.error ?? "Failed");
    } else if (body.channels) {
      setData((d) => (d ? { ...d, channels: body.channels! } : d));
      setNewChannel("");
      setMessage(action === "add" ? "Channel added" : "Channel removed");
    }
  }

  const storageLabel: Record<SettingsData["storage"], string> = {
    neon: "Neon Postgres (synced)",
    supabase: "Supabase Postgres (synced)",
    postgres: "Postgres (synced)",
    file: "Local file (self-hosted)",
    readonly: "Read-only (use env vars)",
  };

  return (
    <div className="mx-auto max-w-3xl px-[4vw] pb-16 pt-10">
      <h1 className="mb-8 text-2xl font-black">Settings</h1>

      {data === null ? (
        <div className="spinner" />
      ) : (
        <div className="space-y-6">
          {/* Status */}
          <section className="rounded-xl border border-white/10 bg-[var(--nb-surface)] p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">System &amp; API Readiness</h2>
              <Focusable
                id="test-keys"
                onClick={() => void runProbes()}
                disabled={probing}
                className="rounded-lg bg-white/10 px-4 py-2 text-xs font-bold hover:bg-[var(--nb-accent)] disabled:opacity-50"
              >
                {probing ? "Testing…" : "Test API Keys & Connections"}
              </Focusable>
            </div>

            <dl className="space-y-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-white/60">App</dt>
                <dd className="font-semibold">{data.app}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/60">Catalog mode</dt>
                <dd className="font-semibold">
                  {data.mode === "demo" ? (
                    <span className="badge badge-outline">DEMO</span>
                  ) : (
                    <span className="badge badge-quality">TMDB</span>
                  )}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/60">Telegram streaming</dt>
                <dd className="font-semibold">
                  {data.telegramConfigured ? (
                    <span className="text-emerald-400">Configured</span>
                  ) : (
                    <span className="text-amber-400">Not configured</span>
                  )}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-white/60">Persistence</dt>
                <dd className="font-semibold">
                  <span className={data.canPersist ? "text-emerald-400" : "text-white/50"}>
                    {storageLabel[data.storage]}
                  </span>
                </dd>
              </div>
            </dl>

            {probes && (
              <div className="mt-5 space-y-2 rounded-lg border border-white/10 bg-black/25 p-4 text-xs">
                {(
                  [
                    ["TMDB API", probes.tmdb],
                    ["Telegram MTProto", probes.telegram],
                    ["Database (Neon / Supabase)", probes.database],
                  ] as const
                ).map(([label, p]) => (
                  <div key={label} className="flex items-center justify-between gap-4">
                    <span className="font-semibold text-white/80">{label}</span>
                    <span
                      className={
                        p.ok
                          ? "text-emerald-400"
                          : p.configured
                            ? "text-rose-400"
                            : "text-white/45"
                      }
                    >
                      {p.ok ? "✓ " : p.configured ? "✕ " : "— "}
                      {p.detail}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Channels */}
          <section className="rounded-xl border border-white/10 bg-[var(--nb-surface)] p-6">
            <h2 className="mb-1 text-lg font-bold">Channels</h2>
            <p className="mb-4 text-xs leading-relaxed text-white/50">
              Telegram channels Nebula searches for movies. The account in
              TELEGRAM_SESSION must already be a member (and authorized) — Nebula
              never joins channels by itself.
            </p>

            <ul className="mb-4 space-y-2">
              {data.channels.length === 0 && (
                <li className="rounded-lg bg-white/5 p-3 text-sm text-white/50">
                  No channels configured. Set TELEGRAM_CHANNELS or add one below.
                </li>
              )}
              {data.channels.map((c, i) => (
                <li
                  key={c}
                  className="flex items-center justify-between rounded-lg bg-white/5 px-4 py-3"
                >
                  <span className="font-semibold">@{c.replace(/^@/, "")}</span>
                  <Focusable
                    id={`ch-rm-${i}`}
                    onClick={() => void mutate("remove", c)}
                    className="rounded-md px-3 py-1 text-xs font-bold text-white/60 hover:bg-[var(--nb-accent)] hover:text-white"
                  >
                    Remove
                  </Focusable>
                </li>
              ))}
            </ul>

            <div className="flex gap-2">
              <input
                value={newChannel}
                onChange={(e) => setNewChannel(e.target.value)}
                placeholder="channel username or -100…"
                className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[var(--nb-surface-2)] px-4 py-2.5 text-sm outline-none placeholder:text-white/25 focus:border-white/40"
              />
              <Focusable
                id="ch-add"
                onClick={() => newChannel.trim() && void mutate("add", newChannel.trim())}
                className="rounded-lg bg-[var(--nb-accent)] px-5 py-2.5 text-sm font-bold hover:brightness-110"
              >
                Add
              </Focusable>
            </div>
            {message && <p className="mt-3 text-xs text-white/60">{message}</p>}
          </section>

          {/* About */}
          <section className="rounded-xl border border-white/10 bg-[var(--nb-surface)] p-6 text-sm leading-relaxed text-white/60">
            <h2 className="mb-3 text-lg font-bold text-white/90">About</h2>
            <p>
              Nebula is a personal streaming front-end for LG webOS TVs. It catalogs
              movies via TMDB and streams media files the operator is authorized to
              access (e.g. their own Telegram channels). Stream responsibly: you are
              responsible for complying with the laws and terms that apply to the
              content you serve.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
