import { describe, expect, it } from "vitest";
import {
  createOrderSchema,
  domainSchema,
  idempotencyKeySchema,
  orderListQuerySchema,
} from "@/server/validation/order.schema";

describe("domainSchema", () => {
  it.each([
    ["acme.com", "acme.com"],
    ["  Acme.COM ", "acme.com"],
    ["mail.acme.co.uk", "mail.acme.co.uk"],
    ["my-company.io", "my-company.io"],
    ["acme.com.", "acme.com"],
    ["xn--bcher-kva.example", "xn--bcher-kva.example"],
  ])("accepts and normalizes %j", (input, expected) => {
    expect(domainSchema.parse(input)).toBe(expected);
  });

  it.each([
    "",
    "localhost",
    "acme",
    "-acme.com",
    "acme-.com",
    "acme..com",
    "acme.c",
    "acme.123",
    "http://acme.com",
    "acme.com/path",
    "user@acme.com",
    "a".repeat(64) + ".com",
    "<script>.com",
  ])("rejects %j", (input) => {
    expect(domainSchema.safeParse(input).success).toBe(false);
  });
});

describe("createOrderSchema", () => {
  const valid = { domain: "acme.com", provider: "google", mailboxCount: 5 };

  it("normalizes provider casing", () => {
    expect(createOrderSchema.parse(valid)).toEqual({
      domain: "acme.com",
      provider: "GOOGLE",
      mailboxCount: 5,
    });
    expect(createOrderSchema.parse({ ...valid, provider: "Microsoft" }).provider).toBe("MICROSOFT");
  });

  it.each([0, 51, 2.5, -1, "5", null])("rejects mailboxCount %j", (mailboxCount) => {
    expect(createOrderSchema.safeParse({ ...valid, mailboxCount }).success).toBe(false);
  });

  it("accepts the 1 and 50 boundaries", () => {
    expect(createOrderSchema.safeParse({ ...valid, mailboxCount: 1 }).success).toBe(true);
    expect(createOrderSchema.safeParse({ ...valid, mailboxCount: 50 }).success).toBe(true);
  });

  it("rejects unknown providers and unknown fields", () => {
    expect(createOrderSchema.safeParse({ ...valid, provider: "yahoo" }).success).toBe(false);
    // e.g. a client trying to set its own status or owner
    expect(createOrderSchema.safeParse({ ...valid, status: "ACTIVE" }).success).toBe(false);
    expect(createOrderSchema.safeParse({ ...valid, userId: "x" }).success).toBe(false);
  });
});

describe("idempotencyKeySchema", () => {
  it("accepts a UUID and rejects missing, short or unsafe keys", () => {
    expect(idempotencyKeySchema.safeParse(crypto.randomUUID()).success).toBe(true);
    expect(idempotencyKeySchema.safeParse(undefined).success).toBe(false);
    expect(idempotencyKeySchema.safeParse("short").success).toBe(false);
    expect(idempotencyKeySchema.safeParse("has spaces in it").success).toBe(false);
    expect(idempotencyKeySchema.safeParse("x".repeat(256)).success).toBe(false);
  });
});

describe("orderListQuerySchema", () => {
  it("applies defaults and treats empty / 'all' filters as no filter", () => {
    expect(orderListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 10 });
    expect(orderListQuerySchema.parse({ status: "", provider: "all" })).toEqual({
      page: 1,
      pageSize: 10,
    });
  });

  it("coerces query-string values and normalizes casing", () => {
    expect(
      orderListQuerySchema.parse({
        status: "failed",
        provider: "google",
        page: "2",
        pageSize: "20",
      }),
    ).toEqual({ status: "FAILED", provider: "GOOGLE", page: 2, pageSize: 20 });
  });

  it("rejects out-of-range paging and unknown filters", () => {
    expect(orderListQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(orderListQuerySchema.safeParse({ pageSize: "500" }).success).toBe(false);
    expect(orderListQuerySchema.safeParse({ status: "DELETED" }).success).toBe(false);
  });
});
