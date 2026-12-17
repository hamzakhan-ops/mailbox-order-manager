import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/server/security/session-token";

const PUBLIC_PAGES = new Set(["/login"]);

/**
 * Runs before every page request:
 *  1. Optimistic auth redirect: no session cookie -> /login. This is a UX shortcut only;
 *     real authorization is done server-side in every page, route handler and service.
 *     (A logged-in user on /login is redirected by the page itself after validating the
 *     session, so a stale cookie can never cause a redirect loop.)
 *  2. Strict Content-Security-Policy with a fresh per-request script nonce.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!PUBLIC_PAGES.has(pathname) && !request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Inline style *attributes* (React style props) can't carry a nonce; scripts stay strict.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
