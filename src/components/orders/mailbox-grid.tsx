import type { MailboxStatus } from "@/generated/prisma/enums";
import type { OrderDetail } from "@/server/services/order.service";

const SLOT: Record<MailboxStatus, { cls: string; label: string }> = {
  PENDING: { cls: "bg-paper-sunken text-ink-faint ring-rule-strong", label: "Queued" },
  PROVISIONING: {
    cls: "hatch bg-st-provisioning-bg text-st-provisioning ring-st-provisioning/40",
    label: "Provisioning",
  },
  ACTIVE: { cls: "bg-st-active-bg text-st-active ring-st-active/30", label: "Active" },
  FAILED: { cls: "bg-st-failed-bg text-st-failed ring-st-failed/40", label: "Failed" },
};

const ORDER: MailboxStatus[] = ["ACTIVE", "PROVISIONING", "PENDING", "FAILED"];

/** Each mailbox as a pigeonhole, coloured by status; failures listed with their reason below. */
export function MailboxGrid({ mailboxes }: { mailboxes: OrderDetail["mailboxes"] }) {
  const counts = ORDER.map((s) => [s, mailboxes.filter((m) => m.status === s).length] as const);
  const failed = mailboxes.filter((m) => m.status === "FAILED");

  return (
    <div>
      <ul className="mb-5 flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
        {counts.map(([status, n]) => (
          <li key={status} className="flex items-center gap-2 text-ink-soft">
            <span aria-hidden className={`size-3 ring-1 ${SLOT[status].cls}`} />
            {SLOT[status].label}
            <span className="font-mono text-ink">{n}</span>
          </li>
        ))}
      </ul>

      <ol className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-2">
        {mailboxes.map((m) => {
          const local = m.address.split("@")[0] ?? m.address;
          return (
            <li
              key={m.id}
              title={`${m.address} · ${SLOT[m.status].label}${m.error ? ` · ${m.error}` : ""}`}
              className={`relative flex flex-col gap-1 px-3 py-2.5 ring-1 ring-inset transition-colors duration-500 ${SLOT[m.status].cls}`}
            >
              <span className="font-mono text-[12.5px] font-medium">{local}</span>
              <span className="flex items-center justify-between text-[10.5px] tracking-wider uppercase opacity-80">
                {SLOT[m.status].label}
                {m.attempts > 1 ? (
                  <span className="font-mono normal-case">×{m.attempts}</span>
                ) : null}
              </span>
              <span className="sr-only">{m.address}</span>
            </li>
          );
        })}
      </ol>

      {failed.length > 0 ? (
        <div className="mt-6 border-l-2 border-st-failed bg-st-failed-bg/50 px-4 py-3">
          <p className="mb-2 text-[11px] font-semibold tracking-[0.14em] text-st-failed uppercase">
            Failed mailboxes
          </p>
          <ul className="flex flex-col gap-1">
            {failed.map((m) => (
              <li key={m.id} className="flex flex-wrap gap-x-3 text-[13px]">
                <span className="font-mono text-ink">{m.address}</span>
                <span className="text-ink-soft">{m.error}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
