import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/server/db";
import { createUser, resetDb } from "./helpers";

/** Verifies the hand-written invariants in the init migration actually hold. */
describe("database invariants", () => {
  let userId: string;

  beforeEach(async () => {
    await resetDb();
    userId = (await createUser("owner@test.dev")).id;
  });

  const order = (overrides: Record<string, unknown> = {}) => ({
    userId,
    domain: "acme.com",
    provider: "GOOGLE" as const,
    mailboxCount: 3,
    idempotencyKey: crypto.randomUUID(),
    requestHash: "0".repeat(64),
    ...overrides,
  });

  it("accepts a valid order", async () => {
    await expect(getDb().order.create({ data: order() })).resolves.toMatchObject({
      status: "PENDING",
    });
  });

  it("rejects mailbox counts outside 1..50", async () => {
    await expect(getDb().order.create({ data: order({ mailboxCount: 0 }) })).rejects.toThrow();
    await expect(getDb().order.create({ data: order({ mailboxCount: 51 }) })).rejects.toThrow();
  });

  it("rejects non-normalized domains", async () => {
    await expect(getDb().order.create({ data: order({ domain: "Acme.com" }) })).rejects.toThrow();
  });

  it("enforces the lease invariant: lease iff PROVISIONING", async () => {
    await expect(
      getDb().order.create({ data: order({ status: "PROVISIONING" }) }),
    ).rejects.toThrow();
    await expect(
      getDb().order.create({
        data: order({ status: "PENDING", lockedBy: "w1", leaseExpiresAt: new Date() }),
      }),
    ).rejects.toThrow();
    await expect(
      getDb().order.create({
        data: order({ status: "PROVISIONING", lockedBy: "w1", leaseExpiresAt: new Date() }),
      }),
    ).resolves.toBeDefined();
  });

  it("enforces one order per (customer, idempotency key)", async () => {
    await getDb().order.create({ data: order({ idempotencyKey: "k1" }) });
    await expect(getDb().order.create({ data: order({ idempotencyKey: "k1" }) })).rejects.toThrow();
  });

  it("keeps the audit log append-only", async () => {
    const created = await getDb().order.create({ data: order() });
    const log = await getDb().orderAuditLog.create({
      data: {
        orderId: created.id,
        toStatus: "PENDING",
        actorType: "USER",
        actorUserId: userId,
        reason: "Order created",
      },
    });
    await expect(
      getDb().orderAuditLog.update({ where: { id: log.id }, data: { reason: "tampered" } }),
    ).rejects.toThrow(/append-only/);
  });
});
