import type { MailboxStatus, OrderStatus, Provider } from "@/generated/prisma/enums";
import { isAdmin, type Actor } from "@/server/domain/actor";
import {
  ForbiddenError,
  IdempotencyKeyReusedError,
  InvalidTransitionError,
  NotFoundError,
} from "@/server/domain/errors";
import { hashOrderRequest, mailboxAddresses } from "@/server/domain/order-request";
import { canTransition, isInProgress } from "@/server/domain/order-state-machine";
import {
  orderRepo,
  type OrderDetailRow,
  type OrderSummaryRow,
} from "@/server/repositories/order.repo";
import { withTransaction } from "@/server/repositories/transaction";
import {
  createOrderSchema,
  idempotencyKeySchema,
  orderIdSchema,
  orderListQuerySchema,
} from "@/server/validation/order.schema";

// ---------------------------------------------------------------------------
// DTOs: what leaves the service. Internal columns (request hash, worker lease)
// never do; actor names in the audit log depend on who is looking.
// ---------------------------------------------------------------------------

export interface OrderSummary {
  id: string;
  domain: string;
  provider: Provider;
  mailboxCount: number;
  activeMailboxes: number;
  status: OrderStatus;
  attempt: number;
  lastError: string | null;
  inProgress: boolean;
  createdAt: Date;
  updatedAt: Date;
  /** Only filled for admins. */
  customer: { name: string; email: string } | null;
}

export interface AuditEntry {
  id: string;
  from: OrderStatus | null;
  to: OrderStatus;
  actor: string;
  actorKind: "customer" | "admin" | "worker" | "system";
  reason: string;
  metadata: unknown;
  at: Date;
}

export interface OrderDetail extends OrderSummary {
  idempotencyKey: string;
  canRetry: boolean;
  mailboxes: {
    id: string;
    address: string;
    status: MailboxStatus;
    externalId: string | null;
    error: string | null;
    attempts: number;
    updatedAt: Date;
  }[];
  audit: AuditEntry[];
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

function toSummary(row: OrderSummaryRow, viewer: Actor): OrderSummary {
  return {
    id: row.id,
    domain: row.domain,
    provider: row.provider,
    mailboxCount: row.mailboxCount,
    activeMailboxes: row._count.mailboxes,
    status: row.status,
    attempt: row.attempt,
    lastError: row.lastError,
    inProgress: isInProgress(row.status),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    customer: isAdmin(viewer) ? row.user : null,
  };
}

function toAuditEntry(log: OrderDetailRow["auditLogs"][number], viewer: Actor): AuditEntry {
  const base = {
    id: log.id,
    from: log.fromStatus,
    to: log.toStatus,
    reason: log.reason,
    metadata: log.metadata,
    at: log.createdAt,
  };
  if (log.actorType === "WORKER") {
    return {
      ...base,
      actorKind: "worker",
      actor: isAdmin(viewer) ? `Worker ${log.workerId ?? ""}`.trim() : "Provisioning worker",
    };
  }
  if (log.actorType === "USER" && log.actorUser) {
    const kind = log.actorUser.role === "ADMIN" ? "admin" : "customer";
    // Customers see "Support team" rather than the name of the admin who acted.
    const name = kind === "admin" && !isAdmin(viewer) ? "Support team" : log.actorUser.name;
    return { ...base, actorKind: kind, actor: name };
  }
  return { ...base, actorKind: "system", actor: "System" };
}

function toDetail(row: OrderDetailRow, viewer: Actor): OrderDetail {
  return {
    ...toSummary(row, viewer),
    idempotencyKey: row.idempotencyKey,
    canRetry: isAdmin(viewer) && canTransition(row.status, "PENDING"),
    mailboxes: row.mailboxes,
    audit: row.auditLogs.map((log) => toAuditEntry(log, viewer)),
  };
}

/** A malformed id is reported exactly like a missing one. */
function parseOrderId(id: string): string {
  const parsed = orderIdSchema.safeParse(id);
  if (!parsed.success) throw new NotFoundError("Order not found");
  return parsed.data;
}

function assertAdmin(actor: Actor): void {
  if (!isAdmin(actor)) throw new ForbiddenError();
}

// ---------------------------------------------------------------------------
// Use cases
// ---------------------------------------------------------------------------

/**
 * Idempotent order creation.
 * - Same key + same body  → the original order, created = false (HTTP 200).
 * - Same key + other body → IdempotencyKeyReusedError (HTTP 409).
 * - Two identical requests racing → the unique index lets exactly one insert win;
 *   the loser reads the winner's order back (see orderRepo.createIfAbsent).
 */
export async function createOrder(
  actor: Actor,
  rawInput: unknown,
  rawIdempotencyKey: unknown,
): Promise<{ order: OrderDetail; created: boolean }> {
  if (isAdmin(actor)) throw new ForbiddenError("Only customers can place orders");
  const idempotencyKey = idempotencyKeySchema.parse(rawIdempotencyKey);
  const input = createOrderSchema.parse(rawInput);
  const requestHash = hashOrderRequest(input);

  // Fast path for a replay: no insert attempt, no unique-violation round trip.
  const existing = await orderRepo.findByIdempotencyKey(actor.id, idempotencyKey);
  if (existing) {
    if (existing.requestHash !== requestHash) throw new IdempotencyKeyReusedError();
    return { order: toDetail(existing, actor), created: false };
  }

  const result = await orderRepo.createIfAbsent(
    {
      userId: actor.id,
      ...input,
      idempotencyKey,
      requestHash,
      mailboxAddresses: mailboxAddresses(input.domain, input.mailboxCount),
    },
    { type: "USER", userId: actor.id },
  );
  if (!result.created && result.requestHash !== requestHash) {
    throw new IdempotencyKeyReusedError();
  }
  return { order: toDetail(result.order, actor), created: result.created };
}

/** Customers only ever see their own orders; admins see everyone's. */
export async function listOrders(actor: Actor, rawQuery: unknown): Promise<Page<OrderSummary>> {
  const query = orderListQuerySchema.parse(rawQuery);
  const { items, total } = await orderRepo.list({
    userId: isAdmin(actor) ? undefined : actor.id,
    status: query.status,
    provider: query.provider,
    skip: (query.page - 1) * query.pageSize,
    take: query.pageSize,
  });
  return {
    items: items.map((row) => toSummary(row, actor)),
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

/** The admin console list: every customer's orders. Customers get Forbidden. */
export async function listAllOrders(actor: Actor, rawQuery: unknown): Promise<Page<OrderSummary>> {
  assertAdmin(actor);
  return listOrders(actor, rawQuery);
}

/** Admin console: orders per status (for the filter tabs), respecting the provider filter. */
export async function getStatusCounts(
  actor: Actor,
  rawQuery: unknown,
): Promise<Record<OrderStatus, number>> {
  assertAdmin(actor);
  const { provider } = orderListQuerySchema.parse(rawQuery);
  return orderRepo.countByStatus(provider);
}

/** A customer asking for someone else's order gets NotFound, never Forbidden. */
export async function getOrder(actor: Actor, rawId: string): Promise<OrderDetail> {
  const id = parseOrderId(rawId);
  const row = await orderRepo.findDetail(id, isAdmin(actor) ? {} : { userId: actor.id });
  if (!row) throw new NotFoundError("Order not found");
  return toDetail(row, actor);
}

/**
 * Admin retry: FAILED → PENDING. Only the failed mailboxes are reset; mailboxes that are
 * already ACTIVE are kept, so a retry never provisions (or bills) a mailbox twice.
 * The row lock + compare-and-set make two simultaneous retries produce one transition.
 */
export async function retryOrder(actor: Actor, rawId: string): Promise<OrderDetail> {
  assertAdmin(actor);
  const id = parseOrderId(rawId);

  await withTransaction(async (tx) => {
    const status = await orderRepo.lockStatus(id, tx);
    if (!status) throw new NotFoundError("Order not found");
    if (!canTransition(status, "PENDING")) throw new InvalidTransitionError(status, "PENDING");

    const reset = await orderRepo.resetFailedMailboxes(id, tx);
    await orderRepo.transition(tx, {
      orderId: id,
      from: status,
      to: "PENDING",
      actor: { type: "USER", userId: actor.id },
      reason: "Retried by admin",
      metadata: { mailboxesReset: reset },
      set: { lastError: null },
    });
  });

  return getOrder(actor, id);
}
