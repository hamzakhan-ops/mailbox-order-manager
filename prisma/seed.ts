/**
 * Seed data: one admin, two customers, and orders in every status with a realistic
 * audit history. Safe to re-run: users are upserted and their orders recreated.
 *
 * Seeded rows are written directly (bypassing the state machine) because this is
 * historical data; every sequence below is a valid path through the state machine.
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { disconnectDb, getDb } from "../src/server/db";
import { hashOrderRequest, mailboxAddresses } from "../src/server/domain/order-request";
import type { OrderStatus, Provider } from "../src/generated/prisma/enums";

export const SEED_PASSWORD = "Password123!";

const USERS = [
  { key: "admin", email: "admin@mailbox.test", name: "Ada Admin", role: "ADMIN" },
  { key: "alice", email: "alice@acme.test", name: "Alice Carter", role: "CUSTOMER" },
  { key: "bob", email: "bob@globex.test", name: "Bob Nguyen", role: "CUSTOMER" },
] as const;

type Outcome = "ACTIVE" | "FAILED" | "RETRIED_ACTIVE";

interface OrderSpec {
  owner: "alice" | "bob";
  domain: string;
  provider: Provider;
  count: number;
  outcome: Outcome;
  failed?: number; // mailboxes that failed on the (last) failed attempt
  daysAgo: number;
}

const ORDERS: OrderSpec[] = [
  {
    owner: "alice",
    domain: "acme-outreach.com",
    provider: "GOOGLE",
    count: 3,
    outcome: "ACTIVE",
    daysAgo: 12,
  },
  {
    owner: "alice",
    domain: "acme-sales.io",
    provider: "MICROSOFT",
    count: 5,
    outcome: "FAILED",
    failed: 2,
    daysAgo: 9,
  },
  {
    owner: "alice",
    domain: "acme-growth.co",
    provider: "GOOGLE",
    count: 10,
    outcome: "ACTIVE",
    daysAgo: 8,
  },
  {
    owner: "alice",
    domain: "acme-mail.net",
    provider: "MICROSOFT",
    count: 2,
    outcome: "RETRIED_ACTIVE",
    failed: 1,
    daysAgo: 7,
  },
  {
    owner: "alice",
    domain: "acme-partners.com",
    provider: "GOOGLE",
    count: 4,
    outcome: "ACTIVE",
    daysAgo: 5,
  },
  {
    owner: "alice",
    domain: "acme-events.org",
    provider: "MICROSOFT",
    count: 1,
    outcome: "ACTIVE",
    daysAgo: 3,
  },
  {
    owner: "alice",
    domain: "acme-hiring.com",
    provider: "GOOGLE",
    count: 6,
    outcome: "FAILED",
    failed: 1,
    daysAgo: 1,
  },
  {
    owner: "bob",
    domain: "globex-leads.com",
    provider: "MICROSOFT",
    count: 4,
    outcome: "ACTIVE",
    daysAgo: 11,
  },
  {
    owner: "bob",
    domain: "globex.io",
    provider: "GOOGLE",
    count: 6,
    outcome: "FAILED",
    failed: 3,
    daysAgo: 10,
  },
  {
    owner: "bob",
    domain: "globex-support.com",
    provider: "GOOGLE",
    count: 2,
    outcome: "ACTIVE",
    daysAgo: 6,
  },
  {
    owner: "bob",
    domain: "globex-ventures.net",
    provider: "MICROSOFT",
    count: 8,
    outcome: "RETRIED_ACTIVE",
    failed: 2,
    daysAgo: 4,
  },
  {
    owner: "bob",
    domain: "globex-labs.dev",
    provider: "GOOGLE",
    count: 3,
    outcome: "ACTIVE",
    daysAgo: 2,
  },
  {
    owner: "bob",
    domain: "globex-news.com",
    provider: "MICROSOFT",
    count: 5,
    outcome: "ACTIVE",
    daysAgo: 2,
  },
  {
    owner: "bob",
    domain: "globex-cloud.io",
    provider: "MICROSOFT",
    count: 2,
    outcome: "FAILED",
    failed: 2,
    daysAgo: 1,
  },
];

const SEED_WORKER = "seed-worker";
const minutes = (n: number) => n * 60_000;

function externalId(provider: Provider): string {
  return `${provider === "GOOGLE" ? "gws" : "m365"}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

async function main() {
  const db = getDb();
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);

  const userIds = {} as Record<(typeof USERS)[number]["key"], string>;
  for (const u of USERS) {
    const user = await db.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.role, passwordHash },
      create: { email: u.email, name: u.name, role: u.role, passwordHash },
    });
    userIds[u.key] = user.id;
  }

  await db.order.deleteMany({ where: { userId: { in: [userIds.alice, userIds.bob] } } });

  for (const [index, spec] of ORDERS.entries()) {
    const ownerId = userIds[spec.owner];
    const createdAt = new Date(Date.now() - spec.daysAgo * 86_400_000 - index * minutes(7));
    const at = (offsetMinutes: number) => new Date(createdAt.getTime() + minutes(offsetMinutes));
    const failedCount = spec.failed ?? 0;
    const finalStatus: OrderStatus = spec.outcome === "FAILED" ? "FAILED" : "ACTIVE";

    type Event = {
      from: OrderStatus | null;
      to: OrderStatus;
      actor: "owner" | "admin" | "worker";
      reason: string;
      minute: number;
    };
    const events: Event[] = [
      { from: null, to: "PENDING", actor: "owner", reason: "Order created", minute: 0 },
      {
        from: "PENDING",
        to: "PROVISIONING",
        actor: "worker",
        reason: "Claimed by worker",
        minute: 1,
      },
    ];
    if (spec.outcome === "ACTIVE") {
      events.push({
        from: "PROVISIONING",
        to: "ACTIVE",
        actor: "worker",
        reason: `All ${spec.count} mailboxes provisioned`,
        minute: 2,
      });
    } else {
      events.push({
        from: "PROVISIONING",
        to: "FAILED",
        actor: "worker",
        reason: `${failedCount} of ${spec.count} mailboxes failed`,
        minute: 2,
      });
    }
    if (spec.outcome === "RETRIED_ACTIVE") {
      events.push(
        { from: "FAILED", to: "PENDING", actor: "admin", reason: "Retried by admin", minute: 30 },
        {
          from: "PENDING",
          to: "PROVISIONING",
          actor: "worker",
          reason: "Claimed by worker",
          minute: 31,
        },
        {
          from: "PROVISIONING",
          to: "ACTIVE",
          actor: "worker",
          reason: `All ${spec.count} mailboxes provisioned`,
          minute: 32,
        },
      );
    }
    const attempt = events.filter((e) => e.to === "PROVISIONING").length;
    const lastEvent = events[events.length - 1];
    if (!lastEvent) throw new Error("unreachable: events is never empty");

    const addresses = mailboxAddresses(spec.domain, spec.count);
    const request = { domain: spec.domain, provider: spec.provider, mailboxCount: spec.count };

    await db.order.create({
      data: {
        userId: ownerId,
        domain: spec.domain,
        provider: spec.provider,
        mailboxCount: spec.count,
        status: finalStatus,
        idempotencyKey: `seed-${index + 1}`,
        requestHash: hashOrderRequest(request),
        attempt,
        lastError:
          finalStatus === "FAILED" ? `${failedCount} of ${spec.count} mailboxes failed` : null,
        createdAt,
        updatedAt: at(lastEvent.minute),
        mailboxes: {
          create: addresses.map((address, i) => {
            const failed = finalStatus === "FAILED" && i >= spec.count - failedCount;
            const retried = spec.outcome === "RETRIED_ACTIVE" && i >= spec.count - failedCount;
            return {
              address,
              status: failed ? "FAILED" : "ACTIVE",
              externalId: failed ? null : externalId(spec.provider),
              error: failed ? "Provider returned 503 (simulated)" : null,
              attempts: retried ? 2 : 1,
              createdAt,
              updatedAt: at(lastEvent.minute),
            } as const;
          }),
        },
        auditLogs: {
          create: events.map((e) => ({
            fromStatus: e.from,
            toStatus: e.to,
            actorType: e.actor === "worker" ? "WORKER" : "USER",
            actorUserId: e.actor === "owner" ? ownerId : e.actor === "admin" ? userIds.admin : null,
            workerId: e.actor === "worker" ? SEED_WORKER : null,
            reason: e.reason,
            createdAt: at(e.minute),
          })),
        },
      },
    });
  }

  console.log(`Seeded ${USERS.length} users and ${ORDERS.length} orders.`);
  console.log(`All seed users share the password: ${SEED_PASSWORD}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
