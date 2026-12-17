import Link from "next/link";
import type { OrderStatus, Provider } from "@/generated/prisma/enums";

const STATUS_TABS: { value?: OrderStatus; label: string; dot: string }[] = [
  { label: "All", dot: "bg-ink" },
  { value: "PENDING", label: "Pending", dot: "bg-st-pending" },
  { value: "PROVISIONING", label: "Provisioning", dot: "bg-st-provisioning" },
  { value: "ACTIVE", label: "Active", dot: "bg-st-active" },
  { value: "FAILED", label: "Failed", dot: "bg-st-failed" },
];

const PROVIDER_OPTIONS: { value?: Provider; label: string }[] = [
  { label: "All providers" },
  { value: "GOOGLE", label: "Google" },
  { value: "MICROSOFT", label: "Microsoft" },
];

/**
 * Filters are links, not client state: the URL is the single source of truth, so a filtered
 * view can be shared or bookmarked, works without JavaScript, and changing a filter resets
 * pagination to page 1.
 */
export function AdminFilters({
  status,
  provider,
  counts,
}: {
  status?: OrderStatus;
  provider?: Provider;
  counts: Record<OrderStatus, number>;
}) {
  const href = (next: { status?: OrderStatus; provider?: Provider }) => {
    const qs = new URLSearchParams();
    if (next.status) qs.set("status", next.status.toLowerCase());
    if (next.provider) qs.set("provider", next.provider.toLowerCase());
    const s = qs.toString();
    return s ? `/admin/orders?${s}` : "/admin/orders";
  };
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <nav
        aria-label="Filter by status"
        className="-mb-px flex overflow-x-auto border-b border-rule"
      >
        {STATUS_TABS.map((tab) => {
          const active = tab.value === status;
          const n = tab.value ? counts[tab.value] : total;
          return (
            <Link
              key={tab.label}
              href={href({ status: tab.value, provider })}
              aria-current={active ? "page" : undefined}
              className={`relative flex items-center gap-2 px-4 py-3 text-sm whitespace-nowrap transition-colors ${
                active ? "text-ink" : "text-ink-faint hover:text-ink"
              }`}
            >
              <span aria-hidden className={`size-1.5 rounded-full ${tab.dot}`} />
              {tab.label}
              <span
                className={`rounded-sm px-1.5 font-mono text-[11px] ${
                  tab.value === "FAILED" && n > 0
                    ? "bg-st-failed text-signal-ink"
                    : "bg-paper-sunken text-ink-soft"
                }`}
              >
                {n}
              </span>
              {active ? (
                <span aria-hidden className="absolute inset-x-2 -bottom-px h-[3px] bg-signal" />
              ) : null}
            </Link>
          );
        })}
      </nav>

      <nav aria-label="Filter by provider" className="flex ring-1 ring-rule-strong ring-inset">
        {PROVIDER_OPTIONS.map((opt) => {
          const active = opt.value === provider;
          return (
            <Link
              key={opt.label}
              href={href({ status, provider: opt.value })}
              aria-current={active ? "true" : undefined}
              className={`px-3.5 py-2 text-[13px] transition-colors ${
                active
                  ? "bg-ink text-paper-raised"
                  : "text-ink-soft hover:bg-paper-sunken hover:text-ink"
              }`}
            >
              {opt.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
