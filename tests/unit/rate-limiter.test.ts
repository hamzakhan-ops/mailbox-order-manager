import { describe, expect, it } from "vitest";
import { createFixedWindowLimiter } from "@/server/security/rate-limiter";

describe("createFixedWindowLimiter", () => {
  const limiter = () => createFixedWindowLimiter({ limit: 3, windowMs: 60_000 });

  it("reserves attempts until the limit, then reports the wait without counting", () => {
    const l = limiter();
    expect([l.tryAcquire("k", 0), l.tryAcquire("k", 0), l.tryAcquire("k", 0)]).toEqual([0, 0, 0]);
    expect(l.tryAcquire("k", 0)).toBe(60);
    expect(l.tryAcquire("k", 45_000)).toBe(15);
  });

  it("opens again after the window", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) l.tryAcquire("k", 0);
    expect(l.tryAcquire("k", 60_000)).toBe(0);
  });

  it("release gives back exactly one attempt", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) l.tryAcquire("k", 0);
    l.release("k");
    expect(l.tryAcquire("k", 0)).toBe(0);
    expect(l.tryAcquire("k", 0)).toBe(60);
    l.release("unknown"); // no-op, no throw
  });

  it("tracks keys independently and can be reset", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) l.tryAcquire("a", 0);
    expect(l.tryAcquire("b", 0)).toBe(0);
    l.reset("a");
    expect(l.tryAcquire("a", 0)).toBe(0);
  });
});
