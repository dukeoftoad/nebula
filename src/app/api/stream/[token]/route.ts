/**
 * THE STREAMING ENDPOINT — GET/HEAD /api/stream/{token}
 *
 * Verified behaviors:
 *  - 206 Partial Content with Content-Range for byte ranges
 *  - 416 with "bytes <star>/total" for out-of-bounds ranges
 *  - 200 with full body for small files / range-less requests
 *  - Every response is chunk-capped (STREAM_CHUNK_MB) so a single request
 *    can never run unbounded; browsers issue follow-up range requests.
 *  - Client disconnects abort the upstream MTProto download (request.signal).
 *  - Telegram offsets are 4096-aligned; the served range is adjusted so it
 *    always covers the requested bytes.
 *
 * Vercel: maxDuration 300s = the Hobby plan maximum (verified Dec 2026
 * against https://vercel.com/docs/plans/hobby). Note: anonymous/temporary
 * (unclaimed) deployments are capped at 60s — the deploy fails above that —
 * so lower to 60 if deploying before claiming, or self-host. Each response
 * is chunk-capped (STREAM_CHUNK_MB), so requests complete quickly and the
 * browser fetches follow-up ranges.
 */
import { NextRequest } from "next/server";
import { json, guard, CORS_HEADERS } from "@/lib/api";
export { corsOptions as OPTIONS } from "@/lib/api";
import { verifyToken } from "@/lib/stream/tokens";
import { planRange, alignDown4096 } from "@/lib/stream/range";
import { iteratorToStream } from "@/lib/stream/pipe";
import { findMkvClusterInChunk, findMkvHeaderEnd, patchSegmentSizeUnknown } from "@/lib/stream/mkv";
import { resolveSource, SourceUnavailableError } from "@/lib/telegram/resolve";
import {
  formatTelegramError,
  getTelegramClient,
  isSessionInvalidatedError,
  resetTelegramClient,
  telegramCache,
} from "@/lib/telegram/client";
import { streamChunkBytes, streamPartBytes } from "@/lib/env";
import bigInt from "big-integer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function baseHeaders(total: number, mime: string): Record<string, string> {
  return {
    "Accept-Ranges": "bytes",
    "Content-Type": mime || "video/mp4",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...CORS_HEADERS,
  };
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const blocked = guard(req, "stream");
  if (blocked) return blocked;

  const { token } = await params;
  const payload = verifyToken(token);
  if (!payload) {
    return json({ error: "Invalid or expired stream token" }, { status: 403 });
  }

  let source;
  try {
    source = await resolveSource(payload);
  } catch (err) {
    if (err instanceof SourceUnavailableError) {
      return json({ error: err.message }, { status: 404 });
    }
    const msg = err instanceof Error ? err.message : "Failed to resolve source";
    return json({ error: msg }, { status: 502 });
  }

  if (source.total <= 0) {
    return json({ error: "Unknown file size" }, { status: 500 });
  }

  /* ---------------- REMOTE (demo) ---------------- */
  if (source.kind === "remote" && source.url) {
    const rangeHeader = req.headers.get("range");
    const upstream = await fetch(source.url, {
      method: req.method,
      headers: rangeHeader ? { Range: rangeHeader } : undefined,
      signal: req.signal,
      redirect: "follow",
    });

    const headers = new Headers();
    for (const h of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
      "etag",
      "last-modified",
    ]) {
      const v = upstream.headers.get(h);
      if (v) headers.set(h, v);
    }
    if (!headers.has("content-type")) headers.set("content-type", "video/mp4");
    if (!headers.has("accept-ranges")) headers.set("accept-ranges", "bytes");
    headers.set("cache-control", "no-store");
    headers.set("x-nebula-source", "demo");

    if (req.method === "HEAD") {
      return new Response(null, { status: upstream.status, headers });
    }

    if (!upstream.ok && upstream.status !== 206) {
      // Relay range errors (416) transparently; map other failures to 502.
      if (upstream.status === 416) {
        return new Response(null, { status: 416, headers });
      }
      return json({ error: `Upstream ${upstream.status}` }, { status: 502 });
    }

    return new Response(upstream.body, {
      status: upstream.status === 206 ? 206 : 200,
      headers,
    });
  }

  /* ---------------- TELEGRAM (MTProto) ---------------- */
  const url = new URL(req.url);
  const tgCache = telegramCache();
  const mkvKey = `${payload.ch ?? ""}:${payload.msg ?? ""}`;

  // 1) MKV Cluster-seek probe: returns { hdrEnd, fromByte, actualTime } for ?probe=1&t=...&dur=...
  if (url.searchParams.get("probe") === "1") {
    const targetSec = Math.max(0, Number(url.searchParams.get("t") ?? "0") || 0);
    const durSec = Math.max(1, Number(url.searchParams.get("dur") ?? "1") || 1);
    let hdrEnd = Number(url.searchParams.get("hdrEnd") ?? "0") || 0;

    try {
      const client = await getTelegramClient();
      const cachedHdr = tgCache.mkvHeaders?.get(mkvKey);
      if (cachedHdr && cachedHdr.exp > Date.now()) {
        hdrEnd = cachedHdr.hdrEnd;
      } else if (hdrEnd <= 0 || hdrEnd >= source.total) {
        const hdrChunks: Buffer[] = [];
        const hdrLimit = Math.min(131072, source.total);
        for await (const c of client.iterDownload(source.message!, {
          offset: bigInt(0),
          limit: hdrLimit,
          requestSize: Math.min(131072, streamPartBytes()),
          signal: req.signal,
        })) {
          hdrChunks.push(Buffer.from(c));
        }
        const hdrBuf = Buffer.concat(hdrChunks);
        const foundEnd = findMkvHeaderEnd(hdrBuf);
        if (!foundEnd) {
          return json({ error: "Could not locate MKV header boundary." }, { status: 422 });
        }
        hdrEnd = foundEnd;
        tgCache.mkvHeaders?.set(mkvKey, {
          hdrEnd,
          buf: patchSegmentSizeUnknown(hdrBuf.subarray(0, hdrEnd)),
          exp: Date.now() + 10 * 60 * 1000,
        });
      }

      if (targetSec <= 1) {
        return json({ hdrEnd, fromByte: hdrEnd, actualTime: 0 });
      }

      const ratio = Math.min(0.995, Math.max(0, targetSec / durSec));
      const approx = hdrEnd + Math.floor(ratio * Math.max(0, source.total - hdrEnd));
      const scanStart = alignDown4096(Math.max(hdrEnd, Math.min(source.total - 65536, approx)));
      const scanLimit = Math.min(4 * 1024 * 1024, source.total - scanStart);
      const scanChunks: Buffer[] = [];
      let cluster: { offset: number; timeSec: number } | null = null;
      for await (const c of client.iterDownload(source.message!, {
        offset: bigInt(scanStart),
        limit: scanLimit,
        requestSize: streamPartBytes(),
        signal: req.signal,
      })) {
        scanChunks.push(Buffer.from(c));
        const combined = Buffer.concat(scanChunks);
        cluster = findMkvClusterInChunk(combined, scanStart, targetSec);
        if (cluster && cluster.timeSec >= targetSec) break;
      }
      if (!cluster) {
        return json({ error: "Could not find a keyframe cluster near that time." }, { status: 422 });
      }
      return json({ hdrEnd, fromByte: cluster.offset, actualTime: cluster.timeSec });
    } catch (err) {
      if (isSessionInvalidatedError(err)) await resetTelegramClient();
      return json({ error: formatTelegramError(err) }, { status: 502 });
    }
  }

  // 2) Virtual spliced MKV stream: ?hdrEnd=<n>&fromByte=<m>
  const hdrEndParam = Number(url.searchParams.get("hdrEnd") ?? "0") || 0;
  const fromByteParam = Number(url.searchParams.get("fromByte") ?? "0") || 0;
  const isSpliced =
    hdrEndParam > 0 &&
    fromByteParam >= hdrEndParam &&
    fromByteParam < source.total;

  const virtualTotal = isSpliced ? hdrEndParam + (source.total - fromByteParam) : source.total;
  const maxChunk = streamChunkBytes();
  const planned = planRange(req.headers.get("range"), virtualTotal, maxChunk);

  if (planned.status === 416) {
    return new Response(null, {
      status: 416,
      headers: {
        ...baseHeaders(virtualTotal, source.mime),
        "Content-Range": `bytes */${virtualTotal}`,
      },
    });
  }

  const headers: Record<string, string> = {
    ...baseHeaders(virtualTotal, source.mime),
    "Content-Length": String(planned.contentLength),
  };
  if (planned.contentRange) headers["Content-Range"] = planned.contentRange;

  if (req.method === "HEAD") {
    return new Response(null, { status: planned.status, headers });
  }

  if (isSpliced) {
    try {
      const client = await getTelegramClient();
      const vStart = planned.start;
      const vEnd = planned.end;

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          try {
            // Part A: MKV Header [vStart .. min(vEnd, hdrEndParam - 1)]
            if (vStart < hdrEndParam) {
              const hdrEndByte = Math.min(vEnd, hdrEndParam - 1);
              const cachedHdr = tgCache.mkvHeaders?.get(mkvKey);
              if (cachedHdr && cachedHdr.exp > Date.now() && cachedHdr.hdrEnd === hdrEndParam) {
                controller.enqueue(cachedHdr.buf.subarray(vStart, hdrEndByte + 1));
              } else {
                const hdrAligned = alignDown4096(vStart);
                const hdrSkip = vStart - hdrAligned;
                const hdrNeed = hdrEndByte - vStart + 1;
                const hdrChunks: Buffer[] = [];
                for await (const c of client.iterDownload(source.message!, {
                  offset: bigInt(hdrAligned),
                  limit: hdrNeed + hdrSkip,
                  requestSize: streamPartBytes(),
                  signal: req.signal,
                })) {
                  hdrChunks.push(Buffer.from(c));
                }
                let hdrSlice: Uint8Array = Buffer.concat(hdrChunks).subarray(hdrSkip, hdrSkip + hdrNeed);
                if (vStart === 0) hdrSlice = patchSegmentSizeUnknown(hdrSlice);
                controller.enqueue(hdrSlice);
              }
            }

            // Part B: Cluster Body [max(vStart, hdrEndParam) .. vEnd] -> [fromByteParam + ... ]
            if (vEnd >= hdrEndParam) {
              const bodyVStart = Math.max(vStart, hdrEndParam);
              const realStart = fromByteParam + (bodyVStart - hdrEndParam);
              const bodyNeed = vEnd - bodyVStart + 1;
              const realAligned = alignDown4096(realStart);
              let toSkip = realStart - realAligned;
              let served = 0;

              for await (const c of client.iterDownload(source.message!, {
                offset: bigInt(realAligned),
                limit: bodyNeed + toSkip,
                requestSize: streamPartBytes(),
                signal: req.signal,
              })) {
                if (req.signal.aborted || served >= bodyNeed) break;
                let chunk: Uint8Array = c as Buffer;
                if (toSkip > 0) {
                  if (chunk.length <= toSkip) { toSkip -= chunk.length; continue; }
                  chunk = chunk.subarray(toSkip);
                  toSkip = 0;
                }
                const rem = bodyNeed - served;
                if (chunk.length > rem) chunk = chunk.subarray(0, rem);
                controller.enqueue(chunk);
                served += chunk.length;
              }
            }
            controller.close();
          } catch (err) {
            if (isSessionInvalidatedError(err)) await resetTelegramClient();
            controller.error(err);
          }
        },
      });

      return new Response(stream, { status: planned.status, headers });
    } catch (err) {
      if (isSessionInvalidatedError(err)) await resetTelegramClient();
      return json({ error: formatTelegramError(err) }, { status: 502 });
    }
  }

  // 3) Standard contiguous Telegram stream
  const alignedStart = planned.status === 206 ? alignDown4096(planned.start) : planned.start;
  const skipBytes = planned.start - alignedStart;
  const downloadLimit = planned.contentLength + skipBytes;

  try {
    const client = await getTelegramClient();
    const iter = client.iterDownload(source.message!, {
      offset: bigInt(alignedStart),
      limit: downloadLimit,
      requestSize: streamPartBytes(),
      signal: req.signal,
    });

    const stream = iteratorToStream(iter as unknown as AsyncIterator<Buffer>, {
      capBytes: planned.contentLength,
      skipBytes,
      signal: req.signal,
    });

    return new Response(stream, { status: planned.status, headers });
  } catch (err) {
    if (isSessionInvalidatedError(err)) {
      await resetTelegramClient();
    }
    const msg = formatTelegramError(err);
    console.error("[nebula] stream error:", err);
    return json({ error: msg }, { status: 502 });
  }
}

export async function HEAD(
  req: NextRequest,
  ctx: { params: Promise<{ token: string }> }
) {
  const res = await GET(req, ctx);
  return new Response(null, { status: res.status, headers: res.headers });
}
