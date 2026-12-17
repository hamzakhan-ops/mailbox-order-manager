import { Prisma } from "@/generated/prisma/client";
import type { OrderStatus, Provider } from "@/generated/prisma/enums";
import { getDb, type Db } from "@/server/db";
import { ConcurrentModificationError } from "@/server/domain/errors";
import { assertTransition } from "@/server/domain/order-state-machine";
import type { Tx } from "./transaction";

/** Who caused an audit event. */
export type AuditActor =
  { type: "USER"; userId: string } | { type: "WORKER"; workerId: string } | { type: "SYSTEM" };

const auditActorColumns = (actor: AuditActor) => ({
  actorType: actor.type,
  actorUserId: actor.type === "USER" ? actor.userId : null,
  workerId: actor.type === "WORKER" ? actor.workerId : null,
});

// Columns exposed outside the repository. Internal fields (request hash, lease) are
// selected only where a caller needs them.
const orderSummarySelect = {
  id: true,
  userId: true,
  domain: true,
  provider: true,
  mailboxCount: true,
  status: true,
  attempt: true,
  lastError: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { name: true, email: true } },
  _count: { select: { mailboxes: { where: { status: "ACTIVE" } } } },
} satisfies Prisma.OrderSelect;

const orderDetailSelect = {
  ...orderSummarySelect,
  idempotencyKey: true,
  mailboxes: {
    select: {
      id: true,
      address: true,
      status: true,
      externalId: true,
      error: true,
      attempts: true,
      updatedAt: true,
    },
    orderBy: { address: "asc" },
  },
  auditLogs: {
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      actorType: true,
      workerId: true,
      reason: true,
      metadata: true,
      createdAt: true,
      actorUser: { select: { id: true, name: true, role: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.OrderSelect;

export type OrderSummaryRow = Prisma.OrderGetPayload<{ select: typeof orderSummarySelect }>;
export type OrderDetailRow = Prisma.OrderGetPayload<{ select: typeof orderDetailSelect }>;

export interface NewOrder {
  userId: string;
  domain: string;
  provider: Provider;
  mailboxCount: number;
  idempotencyKey: string;
  requestHash: string;
  mailboxAddresses: string[];
}

export interface OrderListFilter {
  userId?: string;
  status?: OrderStatus;
  provider?: Provider;
  skip: number;
  take: number;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export const orderRepo = {
  /**
   * Inserts the order, its mailboxes and the creation audit event atomically, unless the
   * customer already has an order with this idempotency key. Concurrent duplicates are
   * resolved by the (user_id, idempotency_key) unique index, never by a read-then-write race.
   */
  async createIfAbsent(
    input: NewOrder,
    actor: AuditActor,
  ): Promise<{ created: boolean; order: OrderDetailRow; requestHash: string }> {
    const db = getDb();
    try {
      const order = await db.order.create({
        data: {
          userId: input.userId,
          domain: input.domain,
          provider: input.provider,
          mailboxCount: input.mailboxCount,
          idempotencyKey: input.idempotencyKey,
          requestHash: input.requestHash,
          mailboxes: { create: input.mailboxAddresses.map((address) => ({ address })) },
          auditLogs: {
            create: { toStatus: "PENDING", reason: "Order created", ...auditActorColumns(actor) },
          },
        },
        select: orderDetailSelect,
      });
      return { created: true, order, requestHash: input.requestHash };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await db.order.findUnique({
        where: {
          userId_idempotencyKey: { userId: input.userId, idempotencyKey: input.idempotencyKey },
        },
        select: { ...orderDetailSelect, requestHash: true },
      });
      if (!existing) throw error; // unique violation on another index: not ours to handle
      const { requestHash, ...order } = existing;
      return { created: false, order, requestHash };
    }
  },

  findByIdempotencyKey(userId: string, idempotencyKey: string, db: Db = getDb()) {
    return db.order.findUnique({
      where: { userId_idempotencyKey: { userId, idempotencyKey } },
      select: { ...orderDetailSelect, requestHash: true },
    });
  },

  /** Pass `userId` to scope the lookup to one customer; a foreign order is simply not found. */
  findDetail(id: string, scope: { userId?: string } = {}, db: Db = getDb()) {
    return db.order.findFirst({
      where: { id, ...(scope.userId ? { userId: scope.userId } : {}) },
      select: orderDetailSelect,
    });
  },

  async list(filter: OrderListFilter): Promise<{ items: OrderSummaryRow[]; total: number }> {
    const where: Prisma.OrderWhereInput = {
      ...(filter.userId ? { userId: filter.userId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.provider ? { provider: filter.provider } : {}),
    };
    const db = getDb();
    const [items, total] = await db.$transaction([
      db.order.findMany({
        where,
        select: orderSummarySelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: filter.skip,
        take: filter.take,
      }),
      db.order.count({ where }),
    ]);
    return { items, total };
  },

  /** Number of orders per status, optionally for one provider (admin console tabs). */
  async countByStatus(provider?: Provider): Promise<Record<OrderStatus, number>> {
    const rows = await getDb().order.groupBy({
      by: ["status"],
      where: provider ? { provider } : {},
      _count: { _all: true },
    });
    const counts: Record<OrderStatus, number> = {
      PENDING: 0,
      PROVISIONING: 0,
      ACTIVE: 0,
      FAILED: 0,
    };
    for (const row of rows) counts[row.status] = row._count._all;
    return counts;
  },

  /** Locks the order row for the rest of the transaction and returns its status. */
  async lockStatus(id: string, tx: Tx): Promise<OrderStatus | null> {
    const rows = await tx.$queryRaw<{ status: OrderStatus }[]>`
      SELECT status FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    return rows[0]?.status ?? null;
  },

  /**
   * THE way to change an order's status. In the caller's transaction:
   *  1. the state machine must allow from → to,
   *  2. compare-and-set: the UPDATE only matches if the status is still `from`
   *     (a concurrent writer that got there first makes this throw instead of overwrite),
   *  3. the audit row is written in the same transaction, so history can't diverge.
   */
  async transition(
    tx: Tx,
    params: {
      orderId: string;
      from: OrderStatus;
      to: OrderStatus;
      actor: AuditActor;
      reason: string;
      metadata?: Prisma.InputJsonValue;
      /** Extra columns to set in the same UPDATE (lease, attempt, lastError). */
      set?: Prisma.OrderUpdateManyMutationInput;
    },
  ): Promise<void> {
    assertTransition(params.from, params.to);
    const { count } = await tx.order.updateMany({
      where: { id: params.orderId, status: params.from },
      data: { ...params.set, status: params.to },
    });
    if (count !== 1) throw new ConcurrentModificationError();
    await tx.orderAuditLog.create({
      data: {
        orderId: params.orderId,
        fromStatus: params.from,
        toStatus: params.to,
        reason: params.reason,
        metadata: params.metadata,
        ...auditActorColumns(params.actor),
      },
    });
  },

  /** On retry: failed mailboxes go back to PENDING; ACTIVE ones are kept, never re-created. */
  async resetFailedMailboxes(orderId: string, tx: Tx): Promise<number> {
    const { count } = await tx.mailbox.updateMany({
      where: { orderId, status: "FAILED" },
      data: { status: "PENDING", error: null },
    });
    return count;
  },
};
