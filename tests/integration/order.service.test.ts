import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/server/domain/actor";
import {
  ForbiddenError,
  IdempotencyKeyReusedError,
  InvalidTransitionError,
  NotFoundError,
} from "@/server/domain/errors";
import { getDb } from "@/server/db";
import {
  createOrder,
  getOrder,
  getStatusCounts,
  listAllOrders,
  listOrders,
  retryOrder,
} from "@/server/services/order.service";
import { createUser, resetDb } from "./helpers";

const toActor = (u: { id: string; email: string; name: string; role: Actor["role"] }): Actor => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
});

const body = { domain: "Acme.COM", provider: "google", mailboxCount: 3 };

describe("order creation (integration)", () => {
  let alice: Actor;
  let bob: Actor;
  let admin: Actor;

  beforeEach(async () => {
    await resetDb();
    alice = toActor(await createUser("alice@test.dev"));
    bob = toActor(await createUser("bob@test.dev"));
    admin = toActor(await createUser("admin@test.dev", "ADMIN"));
  });

  it("creates the order, one mailbox per seat and a creation audit event", async () => {
    const { order, created } = await createOrder(alice, body, "key-create-0001");

    expect(created).toBe(true);
    expect(order).toMatchObject({
      domain: "acme.com", // normalized
      provider: "GOOGLE",
      mailboxCount: 3,
      status: "PENDING",
      attempt: 0,
      inProgress: true,
      customer: null, // customers don't get the customer block
    });
    expect(order.mailboxes.map((m) => [m.address, m.status])).toEqual([
      ["mailbox-01@acme.com", "PENDING"],
      ["mailbox-02@acme.com", "PENDING"],
      ["mailbox-03@acme.com", "PENDING"],
    ]);
    expect(order.audit).toHaveLength(1);
    expect(order.audit[0]).toMatchObject({ from: null, to: "PENDING", actorKind: "customer" });
    expect(order).not.toHaveProperty("requestHash");
  });

  it("returns the original order when the same request is replayed", async () => {
    const first = await createOrder(alice, body, "key-replay-0001");
    const second = await createOrder(alice, { ...body, domain: "acme.com" }, "key-replay-0001");

    expect(second.created).toBe(false);
    expect(second.order.id).toBe(first.order.id);
    expect(await getDb().order.count()).toBe(1);
  });

  it("rejects reuse of a key with a different body", async () => {
    await createOrder(alice, body, "key-reuse-0001");
    await expect(
      createOrder(alice, { ...body, mailboxCount: 4 }, "key-reuse-0001"),
    ).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expect(await getDb().order.count()).toBe(1);
  });

  it("creates exactly one order when the same request arrives concurrently", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => createOrder(alice, body, "key-race-0001")),
    );

    expect(new Set(results.map((r) => r.order.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await getDb().order.count()).toBe(1);
    expect(await getDb().mailbox.count()).toBe(3);
    expect(await getDb().orderAuditLog.count()).toBe(1);
  });

  it("scopes idempotency keys per customer", async () => {
    const a = await createOrder(alice, body, "shared-key-0001");
    const b = await createOrder(bob, body, "shared-key-0001");
    expect(a.order.id).not.toBe(b.order.id);
    expect(b.created).toBe(true);
  });

  it("does not let admins place orders", async () => {
    await expect(createOrder(admin, body, "key-admin-0001")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("rejects invalid input before touching the database", async () => {
    await expect(
      createOrder(alice, { ...body, mailboxCount: 51 }, "key-bad-0001"),
    ).rejects.toThrow();
    await expect(createOrder(alice, body, undefined)).rejects.toThrow(/Idempotency-Key/);
    expect(await getDb().order.count()).toBe(0);
  });
});

describe("order access control (integration)", () => {
  let alice: Actor;
  let bob: Actor;
  let admin: Actor;
  let aliceOrderId: string;

  beforeEach(async () => {
    await resetDb();
    alice = toActor(await createUser("alice@test.dev"));
    bob = toActor(await createUser("bob@test.dev"));
    admin = toActor(await createUser("admin@test.dev", "ADMIN"));
    aliceOrderId = (await createOrder(alice, body, "key-access-0001")).order.id;
    await createOrder(bob, { ...body, domain: "bob.io" }, "key-access-0002");
  });

  it("hides other customers' orders as not found (not forbidden)", async () => {
    await expect(getOrder(bob, aliceOrderId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getOrder(bob, "not-a-uuid")).rejects.toBeInstanceOf(NotFoundError);
    await expect(getOrder(alice, aliceOrderId)).resolves.toMatchObject({ id: aliceOrderId });
  });

  it("lists only the caller's own orders for customers, everything for admins", async () => {
    expect((await listOrders(alice, {})).items.map((o) => o.domain)).toEqual(["acme.com"]);
    expect((await listOrders(bob, {})).items.map((o) => o.domain)).toEqual(["bob.io"]);
    const all = await listOrders(admin, {});
    expect(all.total).toBe(2);
    expect(all.items[0]?.customer).not.toBeNull();
  });

  it("forbids customers from the admin list", async () => {
    await expect(listAllOrders(alice, {})).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listAllOrders(admin, {})).total).toBe(2);
  });

  it("counts orders per status for admins only, respecting the provider filter", async () => {
    await expect(getStatusCounts(alice, {})).rejects.toBeInstanceOf(ForbiddenError);
    expect(await getStatusCounts(admin, {})).toEqual({
      PENDING: 2,
      PROVISIONING: 0,
      ACTIVE: 0,
      FAILED: 0,
    });
    expect((await getStatusCounts(admin, { provider: "microsoft" })).PENDING).toBe(0);
  });

  it("filters and paginates the admin list", async () => {
    const page = await listOrders(admin, { provider: "google", pageSize: "1", page: "2" });
    expect(page).toMatchObject({ page: 2, pageSize: 1, total: 2, totalPages: 2 });
    expect(page.items).toHaveLength(1);
    expect((await listOrders(admin, { status: "failed" })).total).toBe(0);
  });
});

describe("admin retry (integration)", () => {
  let alice: Actor;
  let admin: Actor;
  let orderId: string;

  /** Simulates a worker run that ended with mailbox 3 failed. */
  async function failOrder(id: string) {
    const db = getDb();
    await db.order.update({
      where: { id },
      data: { status: "FAILED", attempt: 1, lastError: "1 of 3 mailboxes failed" },
    });
    const mailboxes = await db.mailbox.findMany({
      where: { orderId: id },
      orderBy: { address: "asc" },
    });
    for (const [i, m] of mailboxes.entries()) {
      await db.mailbox.update({
        where: { id: m.id },
        data:
          i < 2 ? { status: "ACTIVE", externalId: `ext-${i}` } : { status: "FAILED", error: "503" },
      });
    }
  }

  beforeEach(async () => {
    await resetDb();
    alice = toActor(await createUser("alice@test.dev"));
    admin = toActor(await createUser("admin@test.dev", "ADMIN"));
    orderId = (await createOrder(alice, body, "key-retry-0001")).order.id;
  });

  it("moves FAILED → PENDING, resets only failed mailboxes and audits it", async () => {
    await failOrder(orderId);
    const order = await retryOrder(admin, orderId);

    expect(order.status).toBe("PENDING");
    expect(order.lastError).toBeNull();
    expect(order.mailboxes.map((m) => m.status)).toEqual(["ACTIVE", "ACTIVE", "PENDING"]);
    expect(order.mailboxes[0]?.externalId).toBe("ext-0"); // kept, never re-provisioned
    expect(order.audit.at(-1)).toMatchObject({
      from: "FAILED",
      to: "PENDING",
      actorKind: "admin",
      reason: "Retried by admin",
      metadata: { mailboxesReset: 1 },
    });
  });

  it("shows the admin as 'Support team' to the customer", async () => {
    await failOrder(orderId);
    await retryOrder(admin, orderId);
    const seenByCustomer = await getOrder(alice, orderId);
    expect(seenByCustomer.audit.at(-1)?.actor).toBe("Support team");
  });

  it("rejects retrying an order that is not FAILED", async () => {
    await expect(retryOrder(admin, orderId)).rejects.toBeInstanceOf(InvalidTransitionError);
  });

  it("forbids customers from retrying, even their own orders", async () => {
    await failOrder(orderId);
    await expect(retryOrder(alice, orderId)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("applies exactly one transition when two admins retry at once", async () => {
    await failOrder(orderId);
    const results = await Promise.allSettled([
      retryOrder(admin, orderId),
      retryOrder(admin, orderId),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected && rejected.reason).toBeInstanceOf(InvalidTransitionError);
    expect(
      await getDb().orderAuditLog.count({
        where: { orderId, fromStatus: "FAILED", toStatus: "PENDING" },
      }),
    ).toBe(1);
  });
});
