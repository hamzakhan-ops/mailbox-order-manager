import Link from "next/link";
import { ProviderMark } from "@/components/ui/provider-mark";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, formatRelative, shortId } from "@/lib/format";
import type { OrderSummary } from "@/server/services/order.service";
import { RetryButton } from "./retry-button";

function Progress({
  done,
  total,
  status,
}: {
  done: number;
  total: number;
  status: OrderSummary["status"];
}) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  const bar =
    status === "FAILED"
      ? "bg-st-failed"
      : status === "ACTIVE"
        ? "bg-st-active"
        : "bg-st-provisioning";
  return (
    <div className="flex items-center gap-3">
      <span className="w-14 font-mono text-[13px] text-ink tabular-nums">
        {done}
        <span className="text-ink-faint">/{total}</span>
      </span>
      <span
        className="relative hidden h-1 w-20 overflow-hidden bg-paper-sunken md:block"
        aria-hidden
      >
        <span className={`absolute inset-y-0 left-0 ${bar}`} style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}

export function OrdersTable({
  orders,
  variant,
}: {
  orders: OrderSummary[];
  variant: "customer" | "admin";
}) {
  const admin = variant === "admin";
  const href = (id: string) => (admin ? `/admin/orders/${id}` : `/orders/${id}`);

  return (
    <div className="overflow-x-auto border-y border-rule-strong bg-paper-raised/70">
      <table className="w-full min-w-[760px] border-collapse text-left">
        <thead>
          <tr className="border-b border-rule text-[10.5px] font-semibold tracking-[0.14em] text-ink-faint uppercase">
            <th scope="col" className="py-3 pr-4 pl-5 font-semibold">
              Order
            </th>
            {admin ? (
              <th scope="col" className="px-4 py-3 font-semibold">
                Customer
              </th>
            ) : null}
            <th scope="col" className="px-4 py-3 font-semibold">
              Provider
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Mailboxes
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Status
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Created
            </th>
            {admin ? (
              <th scope="col" className="py-3 pr-5 pl-4 text-right font-semibold">
                <span className="sr-only">Actions</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {orders.map((o, i) => (
            <tr
              key={o.id}
              style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
              className={`reveal group border-b border-rule/70 transition-colors last:border-b-0 hover:bg-paper-sunken/60 ${
                o.status === "FAILED" ? "shadow-[inset_3px_0_0_0_var(--st-failed)]" : ""
              }`}
            >
              <td className="py-3.5 pr-4 pl-5">
                <Link href={href(o.id)} className="block focus-visible:outline-offset-4">
                  <span className="block text-[15px] font-medium text-ink group-hover:underline group-hover:decoration-signal group-hover:underline-offset-4">
                    {o.domain}
                  </span>
                  <span className="font-mono text-[11px] text-ink-faint">#{shortId(o.id)}</span>
                </Link>
              </td>
              {admin ? (
                <td className="px-4 py-3.5">
                  <span className="block text-sm text-ink">{o.customer?.name}</span>
                  <span className="font-mono text-[11px] text-ink-faint">{o.customer?.email}</span>
                </td>
              ) : null}
              <td className="px-4 py-3.5">
                <ProviderMark provider={o.provider} />
              </td>
              <td className="px-4 py-3.5">
                <Progress done={o.activeMailboxes} total={o.mailboxCount} status={o.status} />
              </td>
              <td className="px-4 py-3.5">
                <StatusBadge status={o.status} />
                {o.attempt > 1 ? (
                  <span className="ml-2 font-mono text-[11px] text-ink-faint">try {o.attempt}</span>
                ) : null}
              </td>
              <td className="px-4 py-3.5">
                <time
                  dateTime={new Date(o.createdAt).toISOString()}
                  title={formatDateTime(o.createdAt)}
                  className="text-sm text-ink-soft"
                >
                  {formatRelative(o.createdAt)}
                </time>
              </td>
              {admin ? (
                <td className="py-3.5 pr-5 pl-4 text-right">
                  {o.status === "FAILED" ? <RetryButton orderId={o.id} size="sm" /> : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
