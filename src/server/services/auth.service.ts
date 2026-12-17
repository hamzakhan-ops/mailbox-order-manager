import bcrypt from "bcryptjs";
import type { Actor } from "@/server/domain/actor";
import { InvalidCredentialsError, RateLimitedError } from "@/server/domain/errors";
import { getEnv } from "@/server/env";
import { sessionRepo } from "@/server/repositories/session.repo";
import { userRepo } from "@/server/repositories/user.repo";
import { createFixedWindowLimiter, type RateLimiter } from "@/server/security/rate-limiter";
import { generateSessionToken, hashSessionToken } from "@/server/security/session-token";
import type { LoginInput } from "@/server/validation/auth.schema";

const FIFTEEN_MINUTES = 15 * 60_000;

export interface LoginResult {
  token: string;
  expiresAt: Date;
  actor: Actor;
}

interface AuthServiceDeps {
  /** Failed attempts per (ip, email): stops guessing one account's password. */
  accountLimiter: RateLimiter;
  /** Failed attempts per ip: stops spraying one password across many accounts. */
  ipLimiter: RateLimiter;
  now: () => Date;
}

export function createAuthService(deps: AuthServiceDeps) {
  let dummyHash: Promise<string> | undefined;
  // Compared against when the email is unknown, so both paths cost one bcrypt comparison
  // and response timing does not reveal which emails exist.
  const getDummyHash = () => (dummyHash ??= bcrypt.hash("timing-equalizer", 12));

  return {
    async login(input: LoginInput, ctx: { ip: string }): Promise<LoginResult> {
      const accountKey = `${ctx.ip}|${input.email}`;
      const nowMs = deps.now().getTime();
      const wait = Math.max(
        deps.accountLimiter.retryAfter(accountKey, nowMs),
        deps.ipLimiter.retryAfter(ctx.ip, nowMs),
      );
      if (wait > 0) throw new RateLimitedError(wait);

      const user = await userRepo.findByEmail(input.email);
      const passwordOk = await bcrypt.compare(
        input.password,
        user?.passwordHash ?? (await getDummyHash()),
      );
      if (!user || !passwordOk) {
        deps.accountLimiter.recordFailure(accountKey, nowMs);
        deps.ipLimiter.recordFailure(ctx.ip, nowMs);
        throw new InvalidCredentialsError();
      }
      deps.accountLimiter.reset(accountKey);

      const now = deps.now();
      const token = generateSessionToken();
      const expiresAt = new Date(now.getTime() + getEnv().SESSION_TTL_HOURS * 3_600_000);
      await sessionRepo.deleteExpired(now); // opportunistic cleanup, indexed on expires_at
      await sessionRepo.create({ tokenHash: hashSessionToken(token), userId: user.id, expiresAt });

      return {
        token,
        expiresAt,
        actor: { id: user.id, email: user.email, name: user.name, role: user.role },
      };
    },

    /** The actor behind a session cookie value, or null if missing, unknown or expired. */
    async resolveSession(token: string | undefined): Promise<Actor | null> {
      if (!token) return null;
      return sessionRepo.findActiveUser(hashSessionToken(token), deps.now());
    },

    /** Server-side revocation: the cookie value is useless after this, even if it was copied. */
    async logout(token: string | undefined): Promise<void> {
      if (token) await sessionRepo.deleteByTokenHash(hashSessionToken(token));
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;

export const authService: AuthService = createAuthService({
  accountLimiter: createFixedWindowLimiter({ limit: 5, windowMs: FIFTEEN_MINUTES }),
  ipLimiter: createFixedWindowLimiter({ limit: 50, windowMs: FIFTEEN_MINUTES }),
  now: () => new Date(),
});
