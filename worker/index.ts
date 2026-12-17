/**
 * Background provisioning worker. Run with `npm run worker` (in its own terminal).
 * Several instances can run at once: each order is claimed by exactly one of them.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { disconnectDb } from "../src/server/db";
import { getEnv } from "../src/server/env";
import { createProviderRegistry } from "../src/server/providers/registry";
import { createOrderProcessor, type Logger } from "../src/server/worker/order-processor";
import { runWorker } from "../src/server/worker/worker";

const workerId = `${hostname()}:${process.pid}:${randomBytes(2).toString("hex")}`;

// Errors have no enumerable fields, so JSON.stringify would print {} for them.
const errorReplacer = (_key: string, value: unknown) =>
  value instanceof Error ? { name: value.name, message: value.message } : value;

const log =
  (level: "info" | "warn" | "error") => (message: string, meta?: Record<string, unknown>) => {
    const entry = { time: new Date().toISOString(), level, workerId, message, ...meta };
    const line = JSON.stringify(entry, errorReplacer);
    (level === "error" ? console.error : console.log)(line);
  };
const logger: Logger = { info: log("info"), warn: log("warn"), error: log("error") };

async function main() {
  const env = getEnv();
  const controller = new AbortController();

  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.once(sig, () => {
      logger.info(`${sig} received: finishing in-flight orders, then exiting`);
      controller.abort();
    });
  }

  logger.info("worker started", {
    orderConcurrency: env.WORKER_ORDER_CONCURRENCY,
    mailboxConcurrency: env.WORKER_MAILBOX_CONCURRENCY,
    failureRate: env.PROVIDER_FAILURE_RATE,
    latencyMs: [env.PROVIDER_MIN_LATENCY_MS, env.PROVIDER_MAX_LATENCY_MS],
  });

  await runWorker({
    processor: createOrderProcessor({
      workerId,
      registry: createProviderRegistry(env),
      leaseMs: env.WORKER_LEASE_MS,
      mailboxConcurrency: env.WORKER_MAILBOX_CONCURRENCY,
      logger,
    }),
    orderConcurrency: env.WORKER_ORDER_CONCURRENCY,
    pollIntervalMs: env.WORKER_POLL_INTERVAL_MS,
    logger,
    signal: controller.signal,
  });

  logger.info("worker stopped");
}

main()
  .catch((error: unknown) => {
    logger.error("worker crashed", { error });
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
