import type { OrderStatus } from "@/generated/prisma/enums";
import { statusLabel } from "@/components/ui/status-badge";
import { formatDateTime, formatTime } from "@/lib/format";
import type { AuditEntry } from "@/server/services/order.service";

const STAMP: Record<OrderStatus, string> = {
  PENDING: "text-st-pending bg-st-pending-bg",
  PROVISIONING: "text-st-provisioning bg-st-provisioning-bg",
  ACTIVE: "text-st-active bg-st-active-bg",
  FAILED: "text-st-failed bg-st-failed-bg",
};

const ACTOR_TAG: Record<AuditEntry["actorKind"], string> = {
  customer: "Customer",
  admin: "Admin",
  worker: "Worker",
  system: "System",
};

/** The audit log as a postmark ledger: newest first, one stamp per status transition. */
export function AuditTimeline({ entries }: { entries: AuditEntry[] }) {
  const newestFirst = [...entries].reverse();
  return (
    <ol className="relative">
      {newestFirst.map((e, i) => (
        <li key={e.id} className="relative flex gap-4 pb-7 last:pb-0">
          {i < newestFirst.length - 1 ? (
            <span
              aria-hidden
              className="absolute top-8 bottom-0 left-[13px] w-px bg-[repeating-linear-gradient(180deg,var(--rule-strong)_0_4px,transparent_4px_8px)]"
            />
          ) : null}
          <span
            aria-hidden
            className={`postmark relative z-10 mt-0.5 grid size-[27px] shrink-0 place-items-center rounded-full font-display text-[13px] ${STAMP[e.to]}`}
          >
            {statusLabel(e.to)[0]}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] text-ink">
              {e.from ? (
                <>
                  <span className="text-ink-faint">{statusLabel(e.from)}</span>
                  <span className="mx-1.5 text-ink-faint" aria-label="to">
                    →
                  </span>
                </>
              ) : null}
              <span className="font-semibold">{statusLabel(e.to)}</span>
            </p>
            <p className="mt-0.5 text-[13px] text-ink-soft">{e.reason}</p>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-ink-faint">
              <span className="rounded-sm bg-paper-sunken px-1 py-px text-[10px] font-semibold tracking-wider uppercase">
                {ACTOR_TAG[e.actorKind]}
              </span>
              <span>{e.actor}</span>
              <span aria-hidden>·</span>
              <time
                dateTime={new Date(e.at).toISOString()}
                title={formatDateTime(e.at)}
                className="font-mono"
              >
                {formatDateTime(e.at).split(",")[0]} {formatTime(e.at)}
              </time>
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
