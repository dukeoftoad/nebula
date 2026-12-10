/**
 * Converts an async byte iterator (MTProto download / upstream fetch body)
 * into a Web ReadableStream with:
 *  - natural backpressure (pull-based: one chunk buffered max),
 *  - a hard byte cap per response,
 *  - abort propagation (client disconnect cancels the upstream download).
 */

export interface PipeOptions {
  capBytes: number;
  signal?: AbortSignal;
}

export function iteratorToStream(
  iter: AsyncIterator<Uint8Array | Buffer>,
  opts: PipeOptions
): ReadableStream<Uint8Array> {
  let served = 0;
  let done = false;

  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (done) return;
        try {
          if (opts.signal?.aborted || served >= opts.capBytes) {
            controller.close();
            done = true;
            await iter.return?.(undefined as never);
            return;
          }
          const remaining = opts.capBytes - served;
          const res = await iter.next();
          if (res.done || !res.value || res.value.length === 0) {
            done = true;
            if (opts.signal?.aborted) {
              controller.close();
              return;
            }
            if (served < opts.capBytes) {
              controller.error(
                new Error(`Upstream stream ended early (${served}/${opts.capBytes} bytes)`)
              );
              return;
            }
            controller.close();
            return;
          }
          let chunk: Uint8Array = res.value;
          if (chunk.length > remaining) {
            chunk = chunk.subarray(0, remaining);
          }
          controller.enqueue(chunk);
          served += chunk.length;
        } catch (err) {
          done = true;
          try {
            controller.error(err);
          } catch {
            /* stream already closed by client abort */
          }
        }
      },
      async cancel() {
        done = true;
        await iter.return?.(undefined as never);
      },
    },
    { highWaterMark: 1 }
  );
}
