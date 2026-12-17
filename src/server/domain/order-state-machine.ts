import type { OrderStatus } from "@/generated/prisma/enums";
import { InvalidTransitionError } from "./errors";

/**
 * Order lifecycle (from the brief):
 *
 *   PENDING ──► PROVISIONING ──► ACTIVE
 *      ▲              │
 *      │              ▼
 *      └─────────── FAILED        (admin retry: FAILED → PENDING)
 *
 * This table is the single source of truth for which status changes are legal.
 * Everything else (services, worker, repository compare-and-set, UI buttons) asks
 * canTransition()/assertTransition() instead of hard-coding status checks.
 *
 * Who may trigger a transition (customer, admin, worker) is NOT decided here; that is
 * an authorization rule and lives in the services. This module only answers "is
 * from → to a legal move at all?".
 */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  // Only the worker moves an order into PROVISIONING (it holds the lease while it works).
  PENDING: ["PROVISIONING"],
  // Provisioning ends in exactly one outcome.
  PROVISIONING: ["ACTIVE", "FAILED"],
  // Terminal: a delivered order is never re-provisioned.
  ACTIVE: [],
  // Retry goes back to the queue (PENDING), not straight to PROVISIONING, so the worker
  // stays the only component that claims work and every attempt goes through the same path.
  FAILED: ["PENDING"],
  // Self-transitions (X → X) are deliberately absent: they would write audit rows that
  // record no change, and a duplicate retry must fail loudly instead of passing silently.
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/** Throws InvalidTransitionError (HTTP 409) for an illegal move. */
export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

/** A status with no way out. */
export function isTerminal(status: OrderStatus): boolean {
  return ORDER_TRANSITIONS[status].length === 0;
}

/** Statuses the worker is still busy with; the UI polls while an order is in one of these. */
export function isInProgress(status: OrderStatus): boolean {
  return status === "PENDING" || status === "PROVISIONING";
}
