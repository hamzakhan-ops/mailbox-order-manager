import type { Metadata } from "next";
import { OrderDetailView } from "@/components/orders/order-detail-view";
import { requirePageAdmin } from "@/server/http/current-actor";
import { orNotFound } from "@/server/http/page-helpers";
import { getOrder } from "@/server/services/order.service";

export const metadata: Metadata = { title: "Order · Admin" };

export default async function AdminOrderPage({ params }: PageProps<"/admin/orders/[id]">) {
  const actor = await requirePageAdmin();
  const { id } = await params;
  const order = await orNotFound(getOrder(actor, id));
  return <OrderDetailView order={order} backHref="/admin/orders" />;
}
