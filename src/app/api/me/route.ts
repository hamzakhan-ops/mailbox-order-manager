import { requireActor } from "@/server/http/current-actor";
import { json, route } from "@/server/http/route";

export const GET = route(async () => {
  return json({ user: await requireActor() });
});
