import { requireActor } from "@/server/http/current-actor";
import { json, route } from "@/server/http/route";
import { listAllOrders } from "@/server/services/order.service";

/** GET /api/admin/orders?status=&provider=&page=&pageSize= — admin only (403 otherwise). */
export const GET = route(async (req) => {
  const actor = await requireActor();
  return json(await listAllOrders(actor, Object.fromEntries(req.nextUrl.searchParams)));
});
