import { randomUUID } from "node:crypto";
import type { Provider } from "@/generated/prisma/enums";
import type { MailboxProvider, ProvisionMailboxRequest, ProvisionResult } from "./mailbox-provider";

export interface MockProviderOptions {
  /** Probability (0..1) that a call fails. */
  failureRate: number;
  minLatencyMs: number;
  maxLatencyMs: number;
  /** Injectable for deterministic tests. Defaults to Math.random. */
  random?: () => number;
  /** Injectable for fast tests. Defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
}

interface MockProfile {
  id: Provider;
  displayName: string;
  externalIdPrefix: string;
  /** Realistic-looking failure messages, picked at random. */
  failures: readonly string[];
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A simulated provider: a few seconds of latency per call and a configurable random failure
 * rate. Like a real provider it is idempotent: a successful key always returns the same id.
 */
export class MockMailboxProvider implements MailboxProvider {
  readonly id: Provider;
  readonly displayName: string;
  private readonly created = new Map<string, string>();
  private readonly random: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly profile: MockProfile,
    private readonly options: MockProviderOptions,
  ) {
    this.id = profile.id;
    this.displayName = profile.displayName;
    this.random = options.random ?? Math.random;
    this.sleep = options.sleep ?? realSleep;
  }

  async provisionMailbox(request: ProvisionMailboxRequest): Promise<ProvisionResult> {
    const { minLatencyMs, maxLatencyMs, failureRate } = this.options;
    await this.sleep(minLatencyMs + Math.floor(this.random() * (maxLatencyMs - minLatencyMs + 1)));

    const existing = this.created.get(request.idempotencyKey);
    if (existing) return { ok: true, externalId: existing };

    if (this.random() < failureRate) {
      const index = Math.floor(this.random() * this.profile.failures.length);
      return { ok: false, error: this.profile.failures[index] ?? "Provider error (simulated)" };
    }

    const externalId = `${this.profile.externalIdPrefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    this.created.set(request.idempotencyKey, externalId);
    return { ok: true, externalId };
  }
}

export const createMockGoogleWorkspace = (options: MockProviderOptions) =>
  new MockMailboxProvider(
    {
      id: "GOOGLE",
      displayName: "Google Workspace",
      externalIdPrefix: "gws",
      failures: [
        "Google Workspace API 503: backend unavailable (simulated)",
        "Google Workspace API 429: user creation quota exceeded (simulated)",
        "Google Workspace: domain ownership not verified yet (simulated)",
      ],
    },
    options,
  );

export const createMockMicrosoft365 = (options: MockProviderOptions) =>
  new MockMailboxProvider(
    {
      id: "MICROSOFT",
      displayName: "Microsoft 365",
      externalIdPrefix: "m365",
      failures: [
        "Microsoft Graph 503: ServiceUnavailable (simulated)",
        "Microsoft Graph 429: TooManyRequests (simulated)",
        "Microsoft 365: no available licenses in tenant (simulated)",
      ],
    },
    options,
  );
