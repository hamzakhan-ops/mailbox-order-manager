import { z } from "zod";

const PROVIDERS = ["GOOGLE", "MICROSOFT"] as const;
const ORDER_STATUSES = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"] as const;

/**
 * A registrable hostname: dot-separated labels of letters, digits and inner hyphens,
 * ending in an alphabetic TLD. (IDNs must be submitted in punycode, e.g. xn--…)
 */
const DOMAIN_RE =
  /^(?=.{4,253}$)(?:(?!-)[a-z0-9-]{1,63}(?<!-)\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

export const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((d) => d.replace(/\.$/, "")) // tolerate a trailing root dot
  .pipe(z.string().regex(DOMAIN_RE, "Enter a valid domain, e.g. acme.com"));

/** Accepts "google" / "Google" / "GOOGLE" (the brief uses lowercase). */
export const providerSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.enum(PROVIDERS, { error: "Provider must be google or microsoft" }));

export const createOrderSchema = z
  .object({
    domain: domainSchema,
    provider: providerSchema,
    mailboxCount: z
      .number({ error: "Mailbox count must be a number" })
      .int("Mailbox count must be a whole number")
      .min(1, "At least 1 mailbox")
      .max(50, "At most 50 mailboxes"),
  })
  .strict();

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

/** Sent by the client in the Idempotency-Key header; a UUID in practice. */
export const idempotencyKeySchema = z
  .string({ error: "Idempotency-Key header is required" })
  .trim()
  .min(8, "Idempotency-Key must be at least 8 characters")
  .max(255, "Idempotency-Key must be at most 255 characters")
  .regex(/^[A-Za-z0-9._:-]+$/, "Idempotency-Key may only contain letters, digits and . _ : -");

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(
    (v) => (v === "" || v === "all" ? undefined : typeof v === "string" ? v.toUpperCase() : v),
    z.enum(values).optional(),
  );

export const orderListQuerySchema = z.object({
  status: optionalEnum(ORDER_STATUSES),
  provider: optionalEnum(PROVIDERS),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});

export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

export const orderIdSchema = z.uuid();
