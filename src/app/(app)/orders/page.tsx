import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/orders/auto-refresh";
import { OrdersTable } from "@/components/orders/orders-table";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requirePageCustomer } from "@/server/http/current-actor";
import { firstValues, orResetQuery } from "@/server/http/page-helpers";
import { listOrders } from "@/server/services/order.service";

export const metadata: Metadata = { title: "My orders" };

export default async function MyOrdersPage({ searchParams }: PageProps<"/orders">) {
  const actor = await requirePageCustomer();
  const params = firstValues(await searchParams);
  const result = await orResetQuery(listOrders(actor, { page: params.page }), "/orders");
  const inFlight = result.items.filter((o) => o.inProgress).length;

  return (
    <>
      <PageHeader
        eyebrow={`${actor.name.split(" ")[0]}'s account`}
        title="My orders"
        description={
          inFlight > 0 ? (
            <span className="flex flex-col gap-2">
              {`${inFlight} order${inFlight === 1 ? " is" : "s are"} being provisioned right now.`}
              <AutoRefresh active />
            </span>
          ) : (
            "Every mailbox order you've placed, newest first."
          )
        }
        actions={
          <Link href="/orders/new" className={buttonClasses("primary")}>
            New order <span aria-hidden>→</span>
          </Link>
        }
      />

      {result.total === 0 ? (
        <EmptyState title="No orders yet">
          <p>Place your first order to start warming mailboxes.</p>
          <Link href="/orders/new" className={buttonClasses("primary", "md", "mt-6")}>
            Place an order
          </Link>
        </EmptyState>
      ) : (
        <>
          <OrdersTable orders={result.items} variant="customer" />
          <Pagination {...result} basePath="/orders" params={{}} />
        </>
      )}
    </>
  );
}
