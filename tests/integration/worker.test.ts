import { beforeEach, describe, expect, it } from "vitest";
import type { Provider } from "@/generated/prisma/enums";
import { getDb } from "@/server/db";
import type { Actor } from "@/server/domain/actor";
import type {
  MailboxProvider,
  ProviderRegistry,
  ProvisionMailboxRequest,
  ProvisionResult,
} from "@/server/providers/mailbox-provider";
import { workerRepo } from "@/server/repositories/worker.repo";
import { createOrder, getOrder, retryOrder } from "@/server/services/order.service";
import { createOrderProcessor, type Logger } from "@/server/worker/order-processor";
import { createUser, resetDb } from "./helpers";

const silent: Logger = { info() {}, warn() {}, error() {} };

/** A scripted provider: fails the addresses in `failing`, records every call. */
class ScriptedProvider implements MailboxProvider {
  readonly displayName = "Scripted";
  readonly calls: ProvisionMailboxRequest[] = [];
  failing = new Set<string>();
  constructor(
    readonly id: Provider,
    private readonly delayMs = 0,
  ) {}
  async provisionMailbox(req: ProvisionMailboxRequest): Promise<ProvisionResult> {
    this.calls.push(req);
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    return this.failing.has(req.address)
      ? { ok: false, error: "scripted failure" }
      : { ok: true, externalId: `ext-${req.idempotencyKey}` };
  }
}

function setup(delayMs = 0) {
  const google = new ScriptedProvider("GOOGLE", delayMs);
  const microsoft = new ScriptedProvider("MICROSOFT", delayMs);
  const registry: ProviderRegistry = { GOOGLE: google, MICROSOFT: microsoft };
  const processor = (workerId: string) =>
    createOrderProcessor({
      workerId,
      registry,
      leaseMs: 30_000,
      mailboxConcurrency: 3,
      logger: silent,
    });
  return { google, microsoft, processor };
}

const asActor = (u: { id: string; email: string; name: string; role: Actor["role"] }): Actor => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
});

describe("worker (integration)", () => {
  let alice: Actor;
  let admin: Actor;

  beforeEach(async () => {
    await resetDb();
    alice = asActor(await createUser("alice@test.dev"));
    admin = asActor(await createUser("admin@test.dev", "ADMIN"));
  });

  const order = (domain: string, provider = "google", mailboxCount = 3) =>
    createOrder(alice, { domain, provider, mailboxCount }, `key-${domain}`).then((r) => r.order.id);

  it("provisions an order through PENDING → PROVISIONING → ACTIVE and clears the lease", async () => {
    const { google, processor } = setup();
    const id = await order("acme.com");

    const result = await processor("w1").processNext();

    expect(result).toMatchObject({ kind: "done", orderId: id, outcome: { status: "ACTIVE" } });
    // Calls run concurrently (mailboxConcurrency 3), so compare as a set, not by order.
    expect(google.calls.map((c) => c.address).sort()).toEqual([
      "mailbox-01@acme.com",
      "mailbox-02@acme.com",
      "mailbox-03@acme.com",
    ]);
    const detail = await getOrder(alice, id);
    expect(detail.status).toBe("ACTIVE");
    expect(detail.attempt).toBe(1);
    expect(detail.mailboxes.every((m) => m.status === "ACTIVE" && m.externalId)).toBe(true);
    expect(detail.audit.map((a) => `${a.from}>${a.to}`)).toEqual([
      "null>PENDING",
      "PENDING>PROVISIONING",
      "PROVISIONING>ACTIVE",
    ]);
    const row = await getDb().order.findUniqueOrThrow({ where: { id } });
    expect(row.lockedBy).toBeNull();
    expect(row.leaseExpiresAt).toBeNull();
  });

  it("routes each order to its provider strategy", async () => {
    const { google, microsoft, processor } = setup();
    await order("g.com", "google", 1);
    await order("m.com", "microsoft", 2);
    const p = processor("w1");
    await p.processNext();
    await p.processNext();
    expect(google.calls).toHaveLength(1);
    expect(microsoft.calls).toHaveLength(2);
  });

  it("fails the order if any mailbox fails, and a retry provisions only the failed ones", async () => {
    const { google, processor } = setup();
    google.failing.add("mailbox-02@acme.com");
    const id = await order("acme.com");

    expect(await processor("w1").processNext()).toMatchObject({
      outcome: { status: "FAILED", active: 2, failed: 1 },
    });
    let detail = await getOrder(alice, id);
    expect(detail.lastError).toBe("1 of 3 mailboxes failed");
    expect(detail.mailboxes.map((m) => m.status)).toEqual(["ACTIVE", "FAILED", "ACTIVE"]);
    const firstExternalIds = detail.mailboxes.map((m) => m.externalId);

    google.failing.clear();
    google.calls.length = 0;
    await retryOrder(admin, id);
    expect(await processor("w1").processNext()).toMatchObject({ outcome: { status: "ACTIVE" } });

    expect(google.calls.map((c) => c.address)).toEqual(["mailbox-02@acme.com"]);
    detail = await getOrder(alice, id);
    expect(detail.attempt).toBe(2);
    expect(detail.mailboxes[0]?.externalId).toBe(firstExternalIds[0]); // untouched
    expect(detail.mailboxes[1]?.attempts).toBe(2);
  });

  it("returns idle when there is nothing to do", async () => {
    const { processor } = setup();
    expect(await processor("w1").processNext()).toEqual({ kind: "idle" });
  });

  it("never processes the same order twice when workers run concurrently", async () => {
    const { google, processor } = setup(20);
    const ids = await Promise.all(
      ["a.com", "b.com", "c.com", "d.com", "e.com"].map((d) => order(d)),
    );

    // 4 workers, each draining the queue until idle.
    const drain = async (workerId: string) => {
      const p = processor(workerId);
      const handled: string[] = [];
      for (;;) {
        const r = await p.processNext();
        if (r.kind === "idle") return handled;
        handled.push(r.orderId);
      }
    };
    const handled = (await Promise.all(["w1", "w2", "w3", "w4"].map(drain))).flat();

    expect(handled.sort()).toEqual([...ids].sort()); // each order exactly once
    expect(google.calls).toHaveLength(15); // 5 orders × 3 mailboxes, no duplicates
    expect(new Set(google.calls.map((c) => c.idempotencyKey)).size).toBe(15);
    const claims = await getDb().orderAuditLog.groupBy({
      by: ["orderId"],
      where: { fromStatus: "PENDING", toStatus: "PROVISIONING" },
      _count: { _all: true },
    });
    expect(claims.every((c) => c._count._all === 1)).toBe(true);
  });

  it("reaps an order whose worker died, so it can be retried", async () => {
    const id = await order("acme.com");
    const claimed = await workerRepo.claimNext("dead-worker", 30_000);
    expect(claimed?.id).toBe(id);

    expect(await workerRepo.reapExpiredLeases(new Date())).toEqual([]); // lease still valid
    const later = new Date(Date.now() + 60_000);
    expect(await workerRepo.reapExpiredLeases(later)).toEqual([id]);

    const detail = await getOrder(admin, id);
    expect(detail.status).toBe("FAILED");
    expect(detail.canRetry).toBe(true);
    expect(detail.audit.at(-1)).toMatchObject({
      from: "PROVISIONING",
      to: "FAILED",
      actorKind: "system",
    });
  });

  it("a worker that lost its lease cannot write results or finalize", async () => {
    const id = await order("acme.com", "google", 1);
    const claimed = await workerRepo.claimNext("slow-worker", 30_000);
    const mailboxId = claimed?.mailboxes[0]?.id ?? "";
    expect(await workerRepo.startMailbox(mailboxId, "slow-worker")).toBe(true);

    await workerRepo.reapExpiredLeases(new Date(Date.now() + 60_000)); // lease expired meanwhile

    expect(
      await workerRepo.finishMailbox(mailboxId, "slow-worker", { ok: true, externalId: "x" }),
    ).toBe(false);
    expect(await workerRepo.renewLease(id, "slow-worker", 30_000)).toBe(false);
    expect(await workerRepo.finalize(id, "slow-worker")).toBeNull();
    expect((await getOrder(admin, id)).status).toBe("FAILED");
  });
});
