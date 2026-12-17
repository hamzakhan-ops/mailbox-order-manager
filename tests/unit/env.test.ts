import { describe, expect, it } from "vitest";
import { parseEnv } from "@/server/env";

const base = { DATABASE_URL: "postgresql://u:p@localhost:5432/db" };

describe("parseEnv", () => {
  it("applies defaults for optional settings", () => {
    const env = parseEnv(base);
    expect(env.PROVIDER_FAILURE_RATE).toBe(0.2);
    expect(env.SESSION_TTL_HOURS).toBe(12);
    expect(env.WORKER_LEASE_MS).toBe(30000);
  });

  it("coerces numeric strings", () => {
    const env = parseEnv({ ...base, PROVIDER_FAILURE_RATE: "0.5", WORKER_ORDER_CONCURRENCY: "4" });
    expect(env.PROVIDER_FAILURE_RATE).toBe(0.5);
    expect(env.WORKER_ORDER_CONCURRENCY).toBe(4);
  });

  it("rejects a missing or non-postgres DATABASE_URL", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
    expect(() => parseEnv({ DATABASE_URL: "mysql://u:p@h/db" })).toThrow(/DATABASE_URL/);
  });

  it("rejects an inverted latency range", () => {
    expect(() =>
      parseEnv({ ...base, PROVIDER_MIN_LATENCY_MS: "5000", PROVIDER_MAX_LATENCY_MS: "1000" }),
    ).toThrow(/PROVIDER_MAX_LATENCY_MS/);
  });
});
