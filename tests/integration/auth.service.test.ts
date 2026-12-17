import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/server/db";
import { InvalidCredentialsError, RateLimitedError } from "@/server/domain/errors";
import { hashSessionToken } from "@/server/security/session-token";
import { createFixedWindowLimiter } from "@/server/security/rate-limiter";
import { createAuthService, type AuthService } from "@/server/services/auth.service";
import { createUser, resetDb } from "./helpers";

const PASSWORD = "Password123!";
const ip = { ip: "203.0.113.7" };

describe("auth service", () => {
  let auth: AuthService;
  let now: Date;

  beforeEach(async () => {
    await resetDb();
    await createUser("alice@test.dev");
    now = new Date("2026-01-01T00:00:00Z");
    auth = createAuthService({
      accountLimiter: createFixedWindowLimiter({ limit: 3, windowMs: 60_000 }),
      ipLimiter: createFixedWindowLimiter({ limit: 100, windowMs: 60_000 }),
      now: () => now,
    });
  });

  it("logs in and stores only a hash of the session token", async () => {
    const result = await auth.login({ email: "alice@test.dev", password: PASSWORD }, ip);
    expect(result.actor).toMatchObject({ email: "alice@test.dev", role: "CUSTOMER" });
    expect(result.actor).not.toHaveProperty("passwordHash");

    const sessions = await getDb().session.findMany();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.tokenHash).toBe(hashSessionToken(result.token));
    expect(sessions[0]?.tokenHash).not.toBe(result.token);
  });

  it("gives the same error for an unknown email and a wrong password", async () => {
    await expect(
      auth.login({ email: "nobody@test.dev", password: PASSWORD }, ip),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(
      auth.login({ email: "alice@test.dev", password: "wrong" }, ip),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it("rate-limits repeated failures, even with the right password", async () => {
    for (let i = 0; i < 3; i++) {
      await expect(auth.login({ email: "alice@test.dev", password: "x" }, ip)).rejects.toThrow();
    }
    await expect(
      auth.login({ email: "alice@test.dev", password: PASSWORD }, ip),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });

  it("caps a burst of parallel guesses at the limit (no check-then-act race)", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        auth.login({ email: "alice@test.dev", password: `guess-${i}` }, ip),
      ),
    );
    const reasons = results.map((r) => (r.status === "rejected" ? r.reason : r.value));
    // Only 3 attempts (the limit) ever reach bcrypt; the other 7 are refused up front.
    expect(reasons.filter((e) => e instanceof InvalidCredentialsError)).toHaveLength(3);
    expect(reasons.filter((e) => e instanceof RateLimitedError)).toHaveLength(7);
  });

  it("successful logins give their attempt back (shared office IP is not locked out)", async () => {
    const tightIp = createAuthService({
      accountLimiter: createFixedWindowLimiter({ limit: 3, windowMs: 60_000 }),
      ipLimiter: createFixedWindowLimiter({ limit: 3, windowMs: 60_000 }),
      now: () => now,
    });
    for (let i = 0; i < 6; i++) {
      await expect(
        tightIp.login({ email: "alice@test.dev", password: PASSWORD }, ip),
      ).resolves.toBeDefined();
    }
  });

  it("revokes the previous session when logging in again", async () => {
    const first = await auth.login({ email: "alice@test.dev", password: PASSWORD }, ip);
    const second = await auth.login(
      { email: "alice@test.dev", password: PASSWORD },
      { ...ip, previousToken: first.token },
    );
    expect(await auth.resolveSession(first.token)).toBeNull();
    expect(await auth.resolveSession(second.token)).toMatchObject({ email: "alice@test.dev" });
  });

  it("resolves a valid session and rejects unknown or expired ones", async () => {
    const { token } = await auth.login({ email: "alice@test.dev", password: PASSWORD }, ip);
    expect(await auth.resolveSession(token)).toMatchObject({ email: "alice@test.dev" });
    expect(await auth.resolveSession("forged-token")).toBeNull();
    expect(await auth.resolveSession(undefined)).toBeNull();

    now = new Date(now.getTime() + 13 * 3_600_000); // past the 12h default TTL
    expect(await auth.resolveSession(token)).toBeNull();
  });

  it("revokes the session on logout", async () => {
    const { token } = await auth.login({ email: "alice@test.dev", password: PASSWORD }, ip);
    await auth.logout(token);
    expect(await auth.resolveSession(token)).toBeNull();
  });
});
