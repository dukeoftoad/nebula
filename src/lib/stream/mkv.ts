/**
 * Lightweight Matroska (MKV) EBML helpers for server-side Cluster-aligned seeking.
 *
 * LG webOS 4.x (<video> / WebAppManager) marks HTTP-streamed MKV files as
 * non-seekable (video.seekable.length === 0). By splicing the original MKV
 * header (EBML + Segment Info + Tracks) with a Cluster at the target timestamp,
 * the TV plays a 100% valid MKV stream starting at the requested position with
 * zero transcoding or native ffmpeg dependency.
 */

const CLUSTER_ID = [0x1f, 0x43, 0xb6, 0x75] as const;
const SEGMENT_ID = [0x18, 0x53, 0x80, 0x67] as const;

/** Read an unsigned EBML VINT (returns value + byte length, or null). */
function readVint(buf: Buffer, offset: number): { value: number; length: number; unknown: boolean } | null {
  if (offset >= buf.length) return null;
  const first = buf[offset];
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > buf.length) return null;
  let value = first & (mask - 1);
  let allOnes = value === mask - 1;
  for (let i = 1; i < length; i += 1) {
    const b = buf[offset + i];
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }
  return { value, length, unknown: allOnes };
}

/** Read an unsigned big-endian integer of `len` bytes. */
function readUint(buf: Buffer, offset: number, len: number): number {
  let v = 0;
  for (let i = 0; i < len && offset + i < buf.length; i += 1) {
    v = v * 256 + buf[offset + i];
  }
  return v;
}

/**
 * Parse the Timecode (0xE7) inside a Cluster starting at `clusterOffset`.
 * Returns timecode in raw ticks (typically milliseconds), or null if invalid.
 */
function parseClusterTimecode(buf: Buffer, clusterOffset: number): number | null {
  if (clusterOffset + 6 >= buf.length) return null;
  const sizeVint = readVint(buf, clusterOffset + 4);
  if (!sizeVint) return null;
  const bodyStart = clusterOffset + 4 + sizeVint.length;
  // Timecode element (0xE7) is normally within the first few children of a Cluster.
  const scanEnd = Math.min(buf.length - 3, bodyStart + 48);
  for (let p = bodyStart; p < scanEnd; p += 1) {
    if (buf[p] === 0xe7) {
      const tcLen = readVint(buf, p + 1);
      if (tcLen && tcLen.value >= 1 && tcLen.value <= 8 && p + 1 + tcLen.length + tcLen.value <= buf.length) {
        return readUint(buf, p + 1 + tcLen.length, tcLen.value);
      }
    }
  }
  return null;
}

/**
 * Find the byte offset of the first valid MKV Cluster in the initial header chunk.
 * Everything before this offset is the EBML header + Segment Info + Tracks.
 */
export function findMkvHeaderEnd(buf: Buffer): number | null {
  for (let i = 0; i <= buf.length - 12; i += 1) {
    if (
      buf[i] === CLUSTER_ID[0] &&
      buf[i + 1] === CLUSTER_ID[1] &&
      buf[i + 2] === CLUSTER_ID[2] &&
      buf[i + 3] === CLUSTER_ID[3]
    ) {
      const tc = parseClusterTimecode(buf, i);
      if (tc !== null) return i;
    }
  }
  return null;
}

/**
 * Scan a chunk at `baseOffset` for valid MKV Clusters and return the Cluster
 * whose timestamp is closest to `targetSec` (or the first Cluster if `targetSec <= 0`).
 */
export function findMkvClusterInChunk(
  buf: Buffer,
  baseOffset: number,
  targetSec = 0,
  timecodeScaleNs = 1_000_000
): { offset: number; timeSec: number } | null {
  let best: { offset: number; timeSec: number } | null = null;
  let bestDiff = Infinity;

  for (let i = 0; i <= buf.length - 12; i += 1) {
    if (
      buf[i] === CLUSTER_ID[0] &&
      buf[i + 1] === CLUSTER_ID[1] &&
      buf[i + 2] === CLUSTER_ID[2] &&
      buf[i + 3] === CLUSTER_ID[3]
    ) {
      const tc = parseClusterTimecode(buf, i);
      if (tc !== null) {
        const timeSec = (tc * timecodeScaleNs) / 1_000_000_000;
        const candidate = { offset: baseOffset + i, timeSec };
        if (targetSec <= 0) return candidate;
        const diff = Math.abs(timeSec - targetSec);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = candidate;
        }
        // Clusters are chronological; once we pass targetSec, the closest is already found.
        if (timeSec >= targetSec) return best;
      }
    }
  }
  return best;
}

/**
 * Patch the Segment element's size to "unknown" (0x01FFFFFFFFFFFFFF) when it
 * uses an 8-byte VINT so a spliced MKV stream plays cleanly to EOF.
 */
export function patchSegmentSizeUnknown(header: Uint8Array): Uint8Array {
  const out = Buffer.from(header);
  for (let i = 0; i <= Math.min(out.length - 12, 128); i += 1) {
    if (
      out[i] === SEGMENT_ID[0] &&
      out[i + 1] === SEGMENT_ID[1] &&
      out[i + 2] === SEGMENT_ID[2] &&
      out[i + 3] === SEGMENT_ID[3]
    ) {
      const sizeVint = readVint(out, i + 4);
      if (sizeVint && sizeVint.length === 8 && !sizeVint.unknown) {
        out[i + 4] = 0x01;
        for (let k = 1; k < 8; k += 1) out[i + 4 + k] = 0xff;
      }
      break;
    }
  }
  return out;
}
