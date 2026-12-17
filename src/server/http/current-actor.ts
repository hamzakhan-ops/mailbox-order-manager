import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { isAdmin, type Actor } from "@/server/domain/actor";
import { ForbiddenError, UnauthorizedError } from "@/server/domain/errors";
import { authService } from "@/server/services/auth.service";
import { readSessionToken } from "./session-cookie";

/**
 * The authenticated actor for the current request, or null. Memoised per request with
 * React `cache`, so a layout and a page share one session lookup.
 */
export const getCurrentActor = cache(async (): Promise<Actor | null> => {
  return authService.resolveSession(await readSessionToken());
});

// ---- Route handlers: throw AppErrors, which become 401 / 403 JSON responses ----

export async function requireActor(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) throw new UnauthorizedError();
  return actor;
}

export async function requireAdmin(): Promise<Actor> {
  const actor = await requireActor();
  if (!isAdmin(actor)) throw new ForbiddenError();
  return actor;
}

// ---- Pages: redirect or 404 instead of throwing ----

export async function requirePageActor(): Promise<Actor> {
  const actor = await getCurrentActor();
  if (!actor) redirect("/login");
  return actor;
}

/** Customers get a 404 for admin pages: the admin area's existence isn't advertised. */
export async function requirePageAdmin(): Promise<Actor> {
  const actor = await requirePageActor();
  if (!isAdmin(actor)) notFound();
  return actor;
}

/** Customer-only pages (ordering): admins are sent to their console instead. */
export async function requirePageCustomer(): Promise<Actor> {
  const actor = await requirePageActor();
  if (isAdmin(actor)) redirect("/admin/orders");
  return actor;
}
