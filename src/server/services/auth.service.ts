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
    /**
     * @param ctx.previousToken the session cookie sent with the login request, if any. It is
     *   revoked on success so re-logging in (e.g. as another user) never leaves a live session behind.
     */
    async login(
      input: LoginInput,
      ctx: { ip: string; previousToken?: string },
    ): Promise<LoginResult> {
      const accountKey = `${ctx.ip}|${input.email}`;
      const nowMs = deps.now().getTime();

      // Every attempt is counted *before* the first await and refunded on success. Checking
      // here and recording the failure after the ~250 ms bcrypt compare would let a burst of
      // parallel guesses all pass the check (found in the review pass, see AI_WORKLOG §3.5).
      const accountWait = deps.accountLimiter.tryAcquire(accountKey, nowMs);
      if (accountWait > 0) throw new RateLimitedError(accountWait);
      const ipWait = deps.ipLimiter.tryAcquire(ctx.ip, nowMs);
      if (ipWait > 0) {
        deps.accountLimiter.release(accountKey);
        throw new RateLimitedError(ipWait);
      }

      const user = await userRepo.findByEmail(input.email);
      const passwordOk = await bcrypt.compare(
        input.password,
        user?.passwordHash ?? (await getDummyHash()),
      );
      if (!user || !passwordOk) throw new InvalidCredentialsError(); // attempt stays counted

      deps.accountLimiter.reset(accountKey);
      deps.ipLimiter.release(ctx.ip); // a shared office IP isn't locked out by successful logins

      const now = deps.now();
      const token = generateSessionToken();
      const expiresAt = new Date(now.getTime() + getEnv().SESSION_TTL_HOURS * 3_600_000);
      await sessionRepo.deleteExpired(now); // opportunistic cleanup, indexed on expires_at
      await sessionRepo.create({ tokenHash: hashSessionToken(token), userId: user.id, expiresAt });
      if (ctx.previousToken) {
        await sessionRepo.deleteByTokenHash(hashSessionToken(ctx.previousToken));
      }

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
