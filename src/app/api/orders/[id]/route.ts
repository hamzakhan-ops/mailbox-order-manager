import { requireActor } from "@/server/http/current-actor";
import { json, route } from "@/server/http/route";
import { getOrder } from "@/server/services/order.service";

/** GET /api/orders/:id — 404 for orders the caller may not see. */
export const GET = route(async (_req, ctx: RouteContext<"/api/orders/[id]">) => {
  const actor = await requireActor();
  const { id } = await ctx.params;
  return json({ order: await getOrder(actor, id) });
});
