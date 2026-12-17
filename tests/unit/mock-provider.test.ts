import { describe, expect, it } from "vitest";
import {
  createMockGoogleWorkspace,
  createMockMicrosoft365,
} from "@/server/providers/mock-provider";
import { createProviderRegistry } from "@/server/providers/registry";
import { forEachWithConcurrency } from "@/server/worker/concurrency";

/** Deterministic RNG: returns the given values in order, then repeats the last one. */
const sequence = (...values: number[]) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)] ?? 0;
};

const request = { idempotencyKey: "mbx-1", address: "mailbox-01@acme.com", domain: "acme.com" };

describe("mock providers", () => {
  it("succeeds when the roll is above the failure rate", async () => {
    // rolls: latency, failure check
    const provider = createMockGoogleWorkspace({
      failureRate: 0.2,
      minLatencyMs: 0,
      maxLatencyMs: 0,
      random: sequence(0, 0.5),
      sleep: async () => {},
    });
    const result = await provider.provisionMailbox(request);
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.externalId).toMatch(/^gws_[0-9a-f]{16}$/);
  });

  it("fails with a provider-specific message when the roll is below the failure rate", async () => {
    const provider = createMockMicrosoft365({
      failureRate: 0.2,
      minLatencyMs: 0,
      maxLatencyMs: 0,
      random: sequence(0, 0.1, 0),
      sleep: async () => {},
    });
    const result = await provider.provisionMailbox(request);
    expect(result).toEqual({ ok: false, error: expect.stringContaining("Microsoft Graph") });
  });

  it("simulates latency between min and max", async () => {
    const waits: number[] = [];
    const provider = createMockGoogleWorkspace({
      failureRate: 0,
      minLatencyMs: 1500,
      maxLatencyMs: 4000,
      random: sequence(0.99999, 0.9, 0, 0.9),
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    await provider.provisionMailbox({ ...request, idempotencyKey: "a" });
    await provider.provisionMailbox({ ...request, idempotencyKey: "b" });
    expect(waits).toEqual([4000, 1500]);
  });

  it("is idempotent: the same key returns the same mailbox, even under failure rate 1", async () => {
    let failureRate = 0;
    const options = { minLatencyMs: 0, maxLatencyMs: 0, sleep: async () => {} };
    const provider = createMockGoogleWorkspace({
      ...options,
      get failureRate() {
        return failureRate;
      },
    });
    const first = await provider.provisionMailbox(request);
    failureRate = 1;
    const replay = await provider.provisionMailbox(request);
    expect(replay).toEqual(first);
  });

  it("fails roughly at the configured rate", async () => {
    const provider = createMockGoogleWorkspace({
      failureRate: 0.2,
      minLatencyMs: 0,
      maxLatencyMs: 0,
      sleep: async () => {},
    });
    let failures = 0;
    for (let i = 0; i < 2000; i++) {
      const r = await provider.provisionMailbox({ ...request, idempotencyKey: `k${i}` });
      if (!r.ok) failures++;
    }
    expect(failures / 2000).toBeGreaterThan(0.15);
    expect(failures / 2000).toBeLessThan(0.25);
  });

  it("registry maps every Provider to its strategy", () => {
    const registry = createProviderRegistry({
      PROVIDER_FAILURE_RATE: 0.2,
      PROVIDER_MIN_LATENCY_MS: 1,
      PROVIDER_MAX_LATENCY_MS: 2,
    });
    expect(registry.GOOGLE.displayName).toBe("Google Workspace");
    expect(registry.MICROSOFT.displayName).toBe("Microsoft 365");
  });
});

describe("forEachWithConcurrency", () => {
  it("never exceeds the limit and processes every item", async () => {
    let inFlight = 0;
    let peak = 0;
    const seen: number[] = [];
    await forEachWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      seen.push(n);
      inFlight--;
    });
    expect(peak).toBe(3);
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("handles an empty list", async () => {
    await expect(forEachWithConcurrency([], 5, async () => {})).resolves.toBeUndefined();
  });
});
