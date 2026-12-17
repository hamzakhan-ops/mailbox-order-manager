"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Re-renders the server component tree every `intervalMs` while `active` (the order is
 * PENDING or PROVISIONING). Stops on its own once the order settles, and while the tab is hidden.
 */
export function AutoRefresh({
  active,
  intervalMs = 2000,
}: {
  active: boolean;
  intervalMs?: number;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, intervalMs);
    return () => clearInterval(id);
  }, [active, intervalMs, router]);

  if (!active) return null;
  return (
    <span className="inline-flex items-center gap-2 text-[12px] text-ink-faint" aria-live="polite">
      <span aria-hidden className="pulse-dot size-1.5 rounded-full bg-st-provisioning" />
      Live: updating every {intervalMs / 1000}s
    </span>
  );
}
