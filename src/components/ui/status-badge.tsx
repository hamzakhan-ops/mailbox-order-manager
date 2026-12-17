import type { OrderStatus } from "@/generated/prisma/enums";

const STYLES: Record<OrderStatus, { label: string; chip: string; dot: string }> = {
  PENDING: {
    label: "Pending",
    chip: "bg-st-pending-bg text-st-pending",
    dot: "bg-st-pending",
  },
  PROVISIONING: {
    label: "Provisioning",
    chip: "bg-st-provisioning-bg text-st-provisioning",
    dot: "bg-st-provisioning pulse-dot",
  },
  ACTIVE: { label: "Active", chip: "bg-st-active-bg text-st-active", dot: "bg-st-active" },
  FAILED: { label: "Failed", chip: "bg-st-failed-bg text-st-failed", dot: "bg-st-failed" },
};

export function statusLabel(status: OrderStatus): string {
  return STYLES[status].label;
}

export function StatusBadge({ status, large = false }: { status: OrderStatus; large?: boolean }) {
  const s = STYLES[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium tracking-wide uppercase ${s.chip} ${
        large ? "px-3 py-1 text-xs" : "px-2 py-0.5 text-[10.5px]"
      }`}
    >
      <span aria-hidden className={`size-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}
