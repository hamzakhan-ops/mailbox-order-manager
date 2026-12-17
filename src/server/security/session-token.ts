import { createHash, randomBytes } from "node:crypto";

/** Name of the session cookie. `__Host-` (production) forces Secure, Path=/ and no Domain. */
export const SESSION_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-mom_session" : "mom_session";

/** 256 bits of randomness; this raw value only ever lives in the user's cookie. */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What the database stores: a leaked sessions table cannot be replayed as cookies. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
