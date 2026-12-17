import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { InvalidTransitionError, NotFoundError, RateLimitedError } from "@/server/domain/errors";
import { route, toErrorResponse } from "@/server/http/route";

beforeAll(() => {
  process.env.DATABASE_URL ??= "postgresql://u:p@localhost:5432/unit";
  process.env.APP_URL = "http://localhost:3000";
});

const post = (headers: Record<string, string>) =>
  new NextRequest("http://localhost:3000/api/orders", { method: "POST", headers });

describe("toErrorResponse", () => {
  it("maps AppErrors to their status and the error envelope", async () => {
    const res = toErrorResponse(new NotFoundError("Order not found"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "NOT_FOUND", message: "Order not found" } });
  });

  it("includes details and Retry-After where relevant", async () => {
    const transition = toErrorResponse(new InvalidTransitionError("ACTIVE", "PENDING"));
    expect(transition.status).toBe(409);
    expect((await transition.json()).error.details).toEqual({ from: "ACTIVE", to: "PENDING" });

    const limited = toErrorResponse(new RateLimitedError(42));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("42");
  });

  it("maps zod errors to 400 with per-field details", async () => {
    const result = z.object({ mailboxCount: z.number().max(50) }).safeParse({ mailboxCount: 99 });
    if (result.success) throw new Error("expected failure");
    const res = toErrorResponse(result.error);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details[0].path).toBe("mailboxCount");
  });

  it("hides unexpected errors behind a generic 500", async () => {
    const original = console.error;
    console.error = () => {};
    const res = toErrorResponse(new Error("connection string postgres://secret"));
    console.error = original;
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });
});

describe("route() CSRF protection", () => {
  const handler = route(async () => Response.json({ ok: true }));

  it("rejects a POST from another origin", async () => {
    const res = await handler(post({ origin: "https://evil.example" }), {});
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("CSRF_REJECTED");
  });

  it("rejects a cross-site POST without Origin", async () => {
    const res = await handler(post({ "sec-fetch-site": "cross-site" }), {});
    expect(res.status).toBe(403);
  });

  it("allows same-origin POSTs and non-browser clients", async () => {
    expect((await handler(post({ origin: "http://localhost:3000" }), {})).status).toBe(200);
    expect((await handler(post({}), {})).status).toBe(200);
  });

  it("does not check safe methods", async () => {
    const get = new NextRequest("http://localhost:3000/api/orders", {
      headers: { origin: "https://evil.example" },
    });
    expect((await handler(get, {})).status).toBe(200);
  });
});
