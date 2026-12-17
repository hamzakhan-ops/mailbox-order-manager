import type { Provider } from "@/generated/prisma/enums";

export interface ProvisionMailboxRequest {
  /**
   * Stable per mailbox (we pass the mailbox id). A real provider dedupes on it, so a call
   * repeated after a crash or a retry returns the existing mailbox instead of a second one.
   */
  idempotencyKey: string;
  address: string;
  domain: string;
}

export type ProvisionResult = { ok: true; externalId: string } | { ok: false; error: string };

/**
 * Strategy interface: the worker only knows this contract. Adding a provider means adding
 * one implementation and one registry entry; the worker does not change.
 */
export interface MailboxProvider {
  readonly id: Provider;
  readonly displayName: string;
  provisionMailbox(request: ProvisionMailboxRequest): Promise<ProvisionResult>;
}

export type ProviderRegistry = Readonly<Record<Provider, MailboxProvider>>;
