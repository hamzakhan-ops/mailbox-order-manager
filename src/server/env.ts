import { z } from "zod";

/**
 * Environment is validated once, lazily, so that importing a module never crashes a
 * build step that doesn't need the variable (e.g. `next build` without a DB).
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    APP_URL: z.url().default("http://localhost:3000"),
    SESSION_TTL_HOURS: z.coerce
      .number()
      .int()
      .min(1)
      .max(24 * 30)
      .default(12),

    PROVIDER_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0.2),
    PROVIDER_MIN_LATENCY_MS: z.coerce.number().int().min(0).default(1500),
    PROVIDER_MAX_LATENCY_MS: z.coerce.number().int().min(0).default(4000),

    WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(100).default(2000),
    WORKER_ORDER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),
    WORKER_MAILBOX_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
    WORKER_LEASE_MS: z.coerce.number().int().min(5000).default(30000),
  })
  .refine((e) => e.PROVIDER_MAX_LATENCY_MS >= e.PROVIDER_MIN_LATENCY_MS, {
    message: "PROVIDER_MAX_LATENCY_MS must be >= PROVIDER_MIN_LATENCY_MS",
    path: ["PROVIDER_MAX_LATENCY_MS"],
  });

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/** Pure parser, exported for tests. Throws one readable error listing every problem. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}\nSee .env.example.`);
  }
  return parsed.data;
}

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
