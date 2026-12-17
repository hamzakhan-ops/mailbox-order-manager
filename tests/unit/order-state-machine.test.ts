import { describe, expect, it } from "vitest";
import type { OrderStatus } from "@/generated/prisma/enums";
import { InvalidTransitionError } from "@/server/domain/errors";
import {
  ORDER_TRANSITIONS,
  assertTransition,
  canTransition,
  isInProgress,
  isTerminal,
} from "@/server/domain/order-state-machine";

const ALL: OrderStatus[] = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"];

// The brief's state machine, written independently of the implementation.
const ALLOWED = new Set([
  "PENDING>PROVISIONING",
  "PROVISIONING>ACTIVE",
  "PROVISIONING>FAILED",
  "FAILED>PENDING",
]);

describe("order state machine", () => {
  // Exhaustive: every one of the 16 (from, to) pairs, including self-transitions.
  const pairs = ALL.flatMap((from) => ALL.map((to) => [from, to] as const));

  it.each(pairs)("%s → %s", (from, to) => {
    const expected = ALLOWED.has(`${from}>${to}`);
    expect(canTransition(from, to)).toBe(expected);
    if (expected) {
      expect(() => assertTransition(from, to)).not.toThrow();
    } else {
      expect(() => assertTransition(from, to)).toThrow(InvalidTransitionError);
    }
  });

  it("defines every status", () => {
    expect(Object.keys(ORDER_TRANSITIONS).sort()).toEqual([...ALL].sort());
  });

  it("has no duplicate targets", () => {
    for (const targets of Object.values(ORDER_TRANSITIONS)) {
      expect(new Set(targets).size).toBe(targets.length);
    }
  });

  it("treats only ACTIVE as terminal (FAILED can be retried)", () => {
    expect(ALL.filter(isTerminal)).toEqual(["ACTIVE"]);
  });

  it("reports in-progress statuses for UI polling", () => {
    expect(ALL.filter(isInProgress)).toEqual(["PENDING", "PROVISIONING"]);
  });

  it("puts from/to in the error details for the API response", () => {
    try {
      assertTransition("ACTIVE", "PENDING");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidTransitionError);
      expect((error as InvalidTransitionError).details).toEqual({ from: "ACTIVE", to: "PENDING" });
      expect((error as InvalidTransitionError).status).toBe(409);
    }
  });
});
