import { createHash } from "node:crypto";
import type { Provider } from "@/generated/prisma/enums";

/** The normalized fields of a create-order request. */
export interface OrderRequest {
  domain: string;
  provider: Provider;
  mailboxCount: number;
}

/**
 * Fingerprint of a create-order request, stored with the order. Replaying the same
 * Idempotency-Key with a *different* body is detected by comparing hashes.
 * Keys are listed explicitly so property order can never change the hash.
 */
export function hashOrderRequest(req: OrderRequest): string {
  const canonical = JSON.stringify([req.domain, req.provider, req.mailboxCount]);
  return createHash("sha256").update(canonical).digest("hex");
}

/** Deterministic mailbox addresses for an order: mailbox-01@domain … mailbox-50@domain. */
export function mailboxAddresses(domain: string, count: number): string[] {
  const width = Math.max(2, String(count).length);
  return Array.from(
    { length: count },
    (_, i) => `mailbox-${String(i + 1).padStart(width, "0")}@${domain}`,
  );
}
