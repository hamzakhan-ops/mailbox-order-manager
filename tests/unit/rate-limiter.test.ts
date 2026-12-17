import { describe, expect, it } from "vitest";
import { createFixedWindowLimiter } from "@/server/security/rate-limiter";

describe("createFixedWindowLimiter", () => {
  const limiter = () => createFixedWindowLimiter({ limit: 3, windowMs: 60_000 });

  it("allows attempts until the limit is reached", () => {
    const l = limiter();
    for (let i = 0; i < 2; i++) l.recordFailure("k", 0);
    expect(l.retryAfter("k", 0)).toBe(0);
    l.recordFailure("k", 0);
    expect(l.retryAfter("k", 0)).toBe(60);
  });

  it("reports the remaining wait and resets after the window", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) l.recordFailure("k", 0);
    expect(l.retryAfter("k", 45_000)).toBe(15);
    expect(l.retryAfter("k", 60_000)).toBe(0);
  });

  it("tracks keys independently and can be reset", () => {
    const l = limiter();
    for (let i = 0; i < 3; i++) l.recordFailure("a", 0);
    expect(l.retryAfter("b", 0)).toBe(0);
    l.reset("a");
    expect(l.retryAfter("a", 0)).toBe(0);
  });
});
