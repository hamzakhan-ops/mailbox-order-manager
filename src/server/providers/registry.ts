import type { Env } from "@/server/env";
import type { ProviderRegistry } from "./mailbox-provider";
import { createMockGoogleWorkspace, createMockMicrosoft365 } from "./mock-provider";

/**
 * Maps each Provider enum value to its implementation. Swapping a mock for a real client
 * (Google Admin SDK, Microsoft Graph) happens here and nowhere else.
 */
export function createProviderRegistry(
  env: Pick<Env, "PROVIDER_FAILURE_RATE" | "PROVIDER_MIN_LATENCY_MS" | "PROVIDER_MAX_LATENCY_MS">,
): ProviderRegistry {
  const options = {
    failureRate: env.PROVIDER_FAILURE_RATE,
    minLatencyMs: env.PROVIDER_MIN_LATENCY_MS,
    maxLatencyMs: env.PROVIDER_MAX_LATENCY_MS,
  };
  return {
    GOOGLE: createMockGoogleWorkspace(options),
    MICROSOFT: createMockMicrosoft365(options),
  };
}
