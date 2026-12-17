import Link from "next/link";
import type { ReactNode } from "react";
import { ProviderMark } from "@/components/ui/provider-mark";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, shortId } from "@/lib/format";
import type { OrderDetail } from "@/server/services/order.service";
import { AuditTimeline } from "./audit-timeline";
import { AutoRefresh } from "./auto-refresh";
import { MailboxGrid } from "./mailbox-grid";
import { RetryButton } from "./retry-button";

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[10.5px] font-semibold tracking-[0.14em] text-ink-faint uppercase">
        {label}
      </dt>
      <dd className="text-sm text-ink">{children}</dd>
    </div>
  );
}

const HEADLINE: Record<OrderDetail["status"], string> = {
  PENDING: "Queued for provisioning",
  PROVISIONING: "Provisioning in progress",
  ACTIVE: "All mailboxes delivered",
  FAILED: "Provisioning failed",
};

export function OrderDetailView({ order, backHref }: { order: OrderDetail; backHref: string }) {
  return (
    <article className="reveal">
      <Link href={backHref} className="text-[13px] text-ink-faint transition-colors hover:text-ink">
        ← Back to orders
      </Link>

      <header className="mt-6 flex flex-col gap-6 border-b border-rule-strong pb-8 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <StatusBadge status={order.status} large />
            <span className="font-mono text-[12px] text-ink-faint">Order #{shortId(order.id)}</span>
            <AutoRefresh active={order.inProgress} />
          </div>
          <h1 className="font-display text-5xl leading-none tracking-tight break-all md:text-6xl">
            {order.domain}
          </h1>
          <p className="mt-3 text-[15px] text-ink-soft">
            {HEADLINE[order.status]}
            {order.status !== "PENDING" ? (
              <>
                {" "}
                · <span className="font-mono text-ink">{order.activeMailboxes}</span> of{" "}
                <span className="font-mono text-ink">{order.mailboxCount}</span> active
              </>
            ) : null}
          </p>
        </div>
        {order.canRetry ? (
          <div className="flex flex-col items-start gap-2 md:items-end">
            <RetryButton orderId={order.id} />
            <p className="max-w-64 text-[12px] text-ink-faint md:text-right">
              Only failed mailboxes are provisioned again. Active ones are kept.
            </p>
          </div>
        ) : null}
      </header>

      {order.lastError && order.status === "FAILED" ? (
        <p
          role="status"
          className="mt-6 border-l-2 border-signal bg-st-failed-bg/60 px-4 py-3 text-sm text-st-failed"
        >
          {order.lastError}
        </p>
      ) : null}

      <dl className="mt-8 grid grid-cols-2 gap-6 md:grid-cols-5">
        <Meta label="Provider">
          <ProviderMark provider={order.provider} full />
        </Meta>
        <Meta label="Mailboxes">{order.mailboxCount}</Meta>
        <Meta label="Attempts">{order.attempt}</Meta>
        <Meta label="Placed">{formatDateTime(order.createdAt)}</Meta>
        {order.customer ? (
          <Meta label="Customer">
            <span className="block">{order.customer.name}</span>
            <span className="font-mono text-[11px] text-ink-faint">{order.customer.email}</span>
          </Meta>
        ) : (
          <Meta label="Last update">{formatDateTime(order.updatedAt)}</Meta>
        )}
      </dl>

      <div className="mt-12 grid gap-12 lg:grid-cols-[1fr_340px]">
        <section aria-labelledby="mailboxes-heading">
          <h2 id="mailboxes-heading" className="mb-5 font-display text-2xl">
            Mailboxes
          </h2>
          <MailboxGrid mailboxes={order.mailboxes} />
        </section>
        <section aria-labelledby="audit-heading" className="lg:border-l lg:border-rule lg:pl-10">
          <h2 id="audit-heading" className="mb-6 font-display text-2xl">
            Audit log
          </h2>
          <AuditTimeline entries={order.audit} />
        </section>
      </div>
    </article>
  );
}
