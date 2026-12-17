import { workerRepo } from "@/server/repositories/worker.repo";
import type { Logger, OrderProcessor } from "./order-processor";

export interface WorkerLoopOptions {
  processor: OrderProcessor;
  /** Orders processed in parallel by this process. */
  orderConcurrency: number;
  pollIntervalMs: number;
  logger: Logger;
  signal: AbortSignal;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

/**
 * Poll loop. Each of `orderConcurrency` lanes repeatedly claims and processes an order,
 * sleeping when the queue is empty. Lane 0 also reaps orders whose worker died.
 * On abort, lanes stop claiming new work and finish the order they hold (graceful shutdown).
 */
export async function runWorker(opts: WorkerLoopOptions): Promise<void> {
  const { processor, logger, signal } = opts;

  const lane = async (index: number) => {
    while (!signal.aborted) {
      try {
        if (index === 0) {
          const reaped = await workerRepo.reapExpiredLeases();
          if (reaped.length > 0) logger.warn("reaped orders with expired leases", { reaped });
        }
        const result = await processor.processNext();
        if (result.kind === "idle") await sleep(opts.pollIntervalMs, signal);
      } catch (error) {
        // e.g. database briefly unavailable: log, back off, keep going.
        logger.error("worker lane error", { lane: index, error });
        await sleep(opts.pollIntervalMs, signal);
      }
    }
  };

  await Promise.all(Array.from({ length: opts.orderConcurrency }, (_, i) => lane(i)));
}
