import { describe, expect, it } from "vitest";
import { hashOrderRequest, mailboxAddresses } from "@/server/domain/order-request";

describe("hashOrderRequest", () => {
  const req = { domain: "acme.com", provider: "GOOGLE", mailboxCount: 3 } as const;

  it("is stable and independent of property order", () => {
    const reordered = { mailboxCount: 3, provider: "GOOGLE", domain: "acme.com" } as const;
    expect(hashOrderRequest(req)).toBe(hashOrderRequest(reordered));
    expect(hashOrderRequest(req)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes when any field changes", () => {
    const base = hashOrderRequest(req);
    expect(hashOrderRequest({ ...req, domain: "acme.io" })).not.toBe(base);
    expect(hashOrderRequest({ ...req, provider: "MICROSOFT" })).not.toBe(base);
    expect(hashOrderRequest({ ...req, mailboxCount: 4 })).not.toBe(base);
  });
});

describe("mailboxAddresses", () => {
  it("generates zero-padded, unique addresses", () => {
    expect(mailboxAddresses("acme.com", 3)).toEqual([
      "mailbox-01@acme.com",
      "mailbox-02@acme.com",
      "mailbox-03@acme.com",
    ]);
    const fifty = mailboxAddresses("acme.com", 50);
    expect(new Set(fifty).size).toBe(50);
    expect(fifty.at(-1)).toBe("mailbox-50@acme.com");
  });
});
