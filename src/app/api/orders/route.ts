import { requireActor } from "@/server/http/current-actor";
import { json, readJson, route } from "@/server/http/route";
import { createOrder, listOrders } from "@/server/services/order.service";

/** GET /api/orders?status=&provider=&page=&pageSize= — the caller's orders (all, for admins). */
export const GET = route(async (req) => {
  const actor = await requireActor();
  return json(await listOrders(actor, Object.fromEntries(req.nextUrl.searchParams)));
});

/**
 * POST /api/orders  (header: Idempotency-Key)
 * 201 when created, 200 when the same request was replayed.
 */
export const POST = route(async (req) => {
  const actor = await requireActor();
  const { order, created } = await createOrder(
    actor,
    await readJson(req),
    req.headers.get("idempotency-key") ?? undefined,
  );
  const res = json({ order }, created ? 201 : 200);
  if (!created) res.headers.set("Idempotent-Replayed", "true");
  return res;
});
