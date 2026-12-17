import type { Metadata } from "next";
import { AdminFilters } from "@/components/orders/admin-filters";
import { AutoRefresh } from "@/components/orders/auto-refresh";
import { OrdersTable } from "@/components/orders/orders-table";
import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { requirePageAdmin } from "@/server/http/current-actor";
import { firstValues, orResetQuery } from "@/server/http/page-helpers";
import { getStatusCounts, listAllOrders } from "@/server/services/order.service";
import { orderListQuerySchema } from "@/server/validation/order.schema";

export const metadata: Metadata = { title: "All orders" };

export default async function AdminOrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  const actor = await requirePageAdmin(); // customers get a 404
  const params = firstValues(await searchParams);
  const query = { status: params.status, provider: params.provider, page: params.page };

  const [result, counts] = await orResetQuery(
    Promise.all([listAllOrders(actor, query), getStatusCounts(actor, query)]),
    "/admin/orders",
  );
  const { status, provider } = orderListQuerySchema.parse(query);
  const inFlight = counts.PENDING + counts.PROVISIONING;

  return (
    <>
      <PageHeader
        eyebrow="Operations console"
        title="All orders"
        description={
          <span className="flex flex-col gap-2">
            {counts.FAILED > 0
              ? `${counts.FAILED} failed order${counts.FAILED === 1 ? " needs" : "s need"} attention. Retry re-runs only the failed mailboxes.`
              : "Every customer order across both providers."}
            <AutoRefresh active={inFlight > 0} intervalMs={3000} />
          </span>
        }
      />

      <AdminFilters status={status} provider={provider} counts={counts} />

      {result.total === 0 ? (
        <EmptyState title="No orders match">
          <p>Try another status or provider.</p>
        </EmptyState>
      ) : (
        <>
          <OrdersTable orders={result.items} variant="admin" />
          <Pagination
            {...result}
            basePath="/admin/orders"
            params={{ status: params.status, provider: params.provider }}
          />
        </>
      )}
    </>
  );
}
