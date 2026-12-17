import type { ProviderRegistry } from "@/server/providers/mailbox-provider";
import {
  workerRepo,
  type ClaimedOrder,
  type FinalizeOutcome,
} from "@/server/repositories/worker.repo";
import { forEachWithConcurrency } from "./concurrency";

export interface Logger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface OrderProcessorOptions {
  workerId: string;
  registry: ProviderRegistry;
  leaseMs: number;
  mailboxConcurrency: number;
  logger: Logger;
}

export type ProcessResult =
  | { kind: "idle" }
  | { kind: "done"; orderId: string; outcome: FinalizeOutcome }
  | { kind: "lost-lease"; orderId: string };

/**
 * Processes one order end to end: claim → provision each remaining mailbox → finalize.
 *
 * Safety properties:
 *  - a claim is exclusive (SKIP LOCKED + compare-and-set), so two workers never share an order;
 *  - provider calls run outside any DB transaction (no row locks held for seconds);
 *  - a heartbeat renews the lease; every mailbox write is conditional on still holding it,
 *    so a worker that lost its order (e.g. paused past the lease) cannot overwrite anything;
 *  - provider calls are keyed by mailbox id, so repeating one is harmless.
 */
export function createOrderProcessor(opts: OrderProcessorOptions) {
  const { workerId, registry, leaseMs, logger } = opts;

  async function provision(order: ClaimedOrder): Promise<boolean> {
    const provider = registry[order.provider];
    let leaseLost = false;

    const heartbeat = setInterval(
      () => {
        workerRepo
          .renewLease(order.id, workerId, leaseMs)
          .then((held) => {
            if (!held) leaseLost = true;
          })
          .catch((error: unknown) =>
            logger.warn("lease renewal failed", { orderId: order.id, error }),
          );
      },
      Math.max(1000, Math.floor(leaseMs / 3)),
    );

    try {
      await forEachWithConcurrency(order.mailboxes, opts.mailboxConcurrency, async (mailbox) => {
        if (leaseLost || !(await workerRepo.startMailbox(mailbox.id, workerId))) {
          leaseLost = true;
          return;
        }
        let result: Awaited<ReturnType<typeof provider.provisionMailbox>>;
        try {
          result = await provider.provisionMailbox({
            idempotencyKey: mailbox.id,
            address: mailbox.address,
            domain: order.domain,
          });
        } catch (error) {
          // A provider that throws instead of returning a result is treated as a failed call.
          logger.warn("provider threw", { orderId: order.id, mailbox: mailbox.address, error });
          result = { ok: false, error: "Provider call failed unexpectedly" };
        }
        if (!(await workerRepo.finishMailbox(mailbox.id, workerId, result))) leaseLost = true;
      });
    } finally {
      clearInterval(heartbeat);
    }
    return !leaseLost;
  }

  return {
    /** Claims and fully processes the next PENDING order, if any. */
    async processNext(): Promise<ProcessResult> {
      const order = await workerRepo.claimNext(workerId, leaseMs);
      if (!order) return { kind: "idle" };

      logger.info("claimed order", {
        orderId: order.id,
        provider: order.provider,
        attempt: order.attempt,
        mailboxes: order.mailboxes.length,
      });

      const stillHeld = await provision(order);
      const outcome = stillHeld ? await workerRepo.finalize(order.id, workerId) : null;
      if (!outcome) {
        logger.warn("lost lease; leaving order to the reaper", { orderId: order.id });
        return { kind: "lost-lease", orderId: order.id };
      }
      logger.info("finished order", { orderId: order.id, ...outcome });
      return { kind: "done", orderId: order.id, outcome };
    },
  };
}

export type OrderProcessor = ReturnType<typeof createOrderProcessor>;
