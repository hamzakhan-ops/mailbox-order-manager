import { requireActor } from "@/server/http/current-actor";
import { json, route } from "@/server/http/route";
import { retryOrder } from "@/server/services/order.service";

/** POST /api/admin/orders/:id/retry — FAILED → PENDING. 403 for customers, 409 if not FAILED. */
export const POST = route(async (_req, ctx: RouteContext<"/api/admin/orders/[id]/retry">) => {
  const actor = await requireActor();
  const { id } = await ctx.params;
  return json({ order: await retryOrder(actor, id) });
});
