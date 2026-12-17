import type { Provider } from "@/generated/prisma/enums";
import { getDb } from "@/server/db";
import { orderRepo } from "./order.repo";
import { withTransaction } from "./transaction";

export interface ClaimedOrder {
  id: string;
  domain: string;
  provider: Provider;
  attempt: number;
  /** Only mailboxes still to do. ACTIVE ones from an earlier attempt are never returned. */
  mailboxes: { id: string; address: string }[];
}

export interface FinalizeOutcome {
  status: "ACTIVE" | "FAILED";
  active: number;
  failed: number;
}

/** Restricts a write to orders this worker still holds a live lease on. */
const heldBy = (workerId: string) => ({ status: "PROVISIONING" as const, lockedBy: workerId });

export const workerRepo = {
  /**
   * Claims the oldest PENDING order for this worker, or returns null if there is none.
   *
   * `FOR UPDATE SKIP LOCKED` makes concurrent workers skip rows another worker is
   * claiming instead of waiting for them, so each order goes to exactly one worker.
   * The PENDING → PROVISIONING transition (compare-and-set + audit row) then happens in
   * the same transaction, together with the lease and the attempt counter.
   */
  async claimNext(workerId: string, leaseMs: number): Promise<ClaimedOrder | null> {
    return withTransaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id
        FROM orders
        WHERE status = 'PENDING'
        ORDER BY created_at, id
        LIMIT 1
        FOR UPDATE SKIP LOCKED`;
      const id = rows[0]?.id;
      if (!id) return null;

      await orderRepo.transition(tx, {
        orderId: id,
        from: "PENDING",
        to: "PROVISIONING",
        actor: { type: "WORKER", workerId },
        reason: "Claimed by worker",
        set: {
          lockedBy: workerId,
          leaseExpiresAt: new Date(Date.now() + leaseMs),
          attempt: { increment: 1 },
        },
      });

      const order = await tx.order.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          domain: true,
          provider: true,
          attempt: true,
          mailboxes: {
            where: { status: { in: ["PENDING", "PROVISIONING"] } },
            select: { id: true, address: true },
            orderBy: { address: "asc" },
          },
        },
      });
      return order;
    });
  },

  /** Extends the lease. False means the lease was lost (reaped): the worker must stop. */
  async renewLease(orderId: string, workerId: string, leaseMs: number): Promise<boolean> {
    const { count } = await getDb().order.updateMany({
      where: { id: orderId, ...heldBy(workerId) },
      data: { leaseExpiresAt: new Date(Date.now() + leaseMs) },
    });
    return count === 1;
  },

  /** Marks a mailbox in flight. False if the worker no longer holds the order. */
  async startMailbox(mailboxId: string, workerId: string): Promise<boolean> {
    const { count } = await getDb().mailbox.updateMany({
      where: {
        id: mailboxId,
        status: { in: ["PENDING", "PROVISIONING"] },
        order: heldBy(workerId),
      },
      data: { status: "PROVISIONING", attempts: { increment: 1 }, error: null },
    });
    return count === 1;
  },

  /** Records a provider result, only while this worker still holds the order. */
  async finishMailbox(
    mailboxId: string,
    workerId: string,
    result: { ok: true; externalId: string } | { ok: false; error: string },
  ): Promise<boolean> {
    const { count } = await getDb().mailbox.updateMany({
      where: { id: mailboxId, status: "PROVISIONING", order: heldBy(workerId) },
      data: result.ok
        ? { status: "ACTIVE", externalId: result.externalId, error: null }
        : { status: "FAILED", error: result.error.slice(0, 500) },
    });
    return count === 1;
  },

  /**
   * Moves the order to ACTIVE (every mailbox ACTIVE) or FAILED, clears the lease and audits
   * the outcome. Returns null if this worker lost the order in the meantime.
   */
  async finalize(orderId: string, workerId: string): Promise<FinalizeOutcome | null> {
    return withTransaction(async (tx) => {
      const rows = await tx.$queryRaw<{ locked_by: string | null; status: string }[]>`
        SELECT locked_by, status FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
      const row = rows[0];
      if (!row || row.status !== "PROVISIONING" || row.locked_by !== workerId) return null;

      const counts = await tx.mailbox.groupBy({
        by: ["status"],
        where: { orderId },
        _count: { _all: true },
      });
      const count = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
      const total = counts.reduce((sum, c) => sum + c._count._all, 0);
      const active = count("ACTIVE");
      const failed = total - active;
      const status = failed === 0 ? "ACTIVE" : "FAILED";
      const reason =
        status === "ACTIVE"
          ? `All ${total} mailboxes provisioned`
          : `${failed} of ${total} mailboxes failed`;

      await orderRepo.transition(tx, {
        orderId,
        from: "PROVISIONING",
        to: status,
        actor: { type: "WORKER", workerId },
        reason,
        metadata: { active, failed, total },
        set: {
          lockedBy: null,
          leaseExpiresAt: null,
          lastError: status === "FAILED" ? reason : null,
        },
      });
      return { status, active, failed };
    });
  },

  /**
   * Fails orders whose worker died (lease expired without renewal) so an admin can retry.
   * In-flight mailboxes are marked FAILED: their outcome is unknown, and a retry is safe
   * because provider calls are idempotent on the mailbox id. Returns the reaped order ids.
   */
  async reapExpiredLeases(now: Date = new Date()): Promise<string[]> {
    return withTransaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM orders
        WHERE status = 'PROVISIONING' AND lease_expires_at < ${now}
        ORDER BY lease_expires_at
        LIMIT 20
        FOR UPDATE SKIP LOCKED`;
      for (const { id } of rows) {
        await tx.mailbox.updateMany({
          where: { orderId: id, status: { in: ["PENDING", "PROVISIONING"] } },
          data: { status: "FAILED", error: "Worker stopped before finishing (lease expired)" },
        });
        await orderRepo.transition(tx, {
          orderId: id,
          from: "PROVISIONING",
          to: "FAILED",
          actor: { type: "SYSTEM" },
          reason: "Worker lease expired; marked failed so it can be retried",
          set: { lockedBy: null, leaseExpiresAt: null, lastError: "Worker lease expired" },
        });
      }
      return rows.map((r) => r.id);
    });
  },
};
