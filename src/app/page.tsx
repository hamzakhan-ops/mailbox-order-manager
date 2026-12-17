import { redirect } from "next/navigation";
import { isAdmin } from "@/server/domain/actor";
import { requirePageActor } from "@/server/http/current-actor";

/** Entry point: send each role to its home. */
export default async function Home() {
  const actor = await requirePageActor();
  redirect(isAdmin(actor) ? "/admin/orders" : "/orders");
}
