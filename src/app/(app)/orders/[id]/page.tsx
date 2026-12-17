import type { Metadata } from "next";
import { OrderDetailView } from "@/components/orders/order-detail-view";
import { requirePageCustomer } from "@/server/http/current-actor";
import { orNotFound } from "@/server/http/page-helpers";
import { getOrder } from "@/server/services/order.service";

export const metadata: Metadata = { title: "Order" };

/** Scoped by the service: another customer's order id renders the 404 page. */
export default async function OrderPage({ params }: PageProps<"/orders/[id]">) {
  const actor = await requirePageCustomer();
  const { id } = await params;
  const order = await orNotFound(getOrder(actor, id));
  return <OrderDetailView order={order} backHref="/orders" />;
}
