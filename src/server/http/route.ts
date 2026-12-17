import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { AppError, CsrfError, ValidationError } from "@/server/domain/errors";
import { getEnv } from "@/server/env";

export interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Wraps every route handler:
 *  - rejects cross-site state-changing requests (CSRF),
 *  - converts thrown AppError / ZodError into the one error envelope,
 *  - hides anything unexpected behind a generic 500 (logged server-side).
 * Handlers stay thin: authenticate, validate, call one service, return json().
 */
export function route<Ctx>(handler: (req: NextRequest, ctx: Ctx) => Promise<Response>) {
  return async (req: NextRequest, ctx: Ctx): Promise<Response> => {
    try {
      if (!SAFE_METHODS.has(req.method)) assertSameOrigin(req);
      return await handler(req, ctx);
    } catch (error) {
      return toErrorResponse(error);
    }
  };
}

export function json<T>(data: T, status = 200): NextResponse<T> {
  return NextResponse.json(data, { status });
}

export function toErrorResponse(error: unknown): NextResponse<ErrorBody> {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 400 },
    );
  }
  if (error instanceof AppError) {
    const headers = new Headers();
    if (error.code === "RATE_LIMITED" && isRetryAfter(error.details)) {
      headers.set("Retry-After", String(error.details.retryAfterSeconds));
    }
    const body: ErrorBody = { error: { code: error.code, message: error.message } };
    if (error.details !== undefined) body.error.details = error.details;
    return NextResponse.json(body, { status: error.status, headers });
  }
  // Never leak stack traces, SQL or Prisma messages to the client.
  console.error("[unhandled]", error);
  return NextResponse.json(
    { error: { code: "INTERNAL_ERROR", message: "Something went wrong" } },
    { status: 500 },
  );
}

/**
 * Browsers always send Origin on cross-origin POST/PATCH/DELETE, so a mismatch means the
 * request was forged by another site. Accepts the configured APP_URL and the origin the
 * request was addressed to (so both localhost and 127.0.0.1 work). Requests without Origin
 * come from non-browser clients, which cannot carry a victim's cookies, and fall back to
 * Sec-Fetch-Site.
 */
export function assertSameOrigin(req: NextRequest): void {
  const origin = req.headers.get("origin");
  if (origin) {
    const allowed = new Set([new URL(getEnv().APP_URL).origin, req.nextUrl.origin]);
    if (!allowed.has(origin)) throw new CsrfError();
    return;
  }
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw new CsrfError();
}

/** Parses a JSON body; a malformed body is a 400, not a 500. */
export async function readJson(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }
}

/**
 * Best-effort client IP for rate limiting. X-Forwarded-For is only trustworthy behind a
 * proxy that overwrites it; see README "Known limitations".
 */
export function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip") || "unknown";
}

function isRetryAfter(details: unknown): details is { retryAfterSeconds: number } {
  return (
    typeof details === "object" &&
    details !== null &&
    typeof (details as { retryAfterSeconds?: unknown }).retryAfterSeconds === "number"
  );
}
