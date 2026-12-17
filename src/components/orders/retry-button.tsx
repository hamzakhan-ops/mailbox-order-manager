"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Spinner } from "@/components/ui/button";
import { apiPost } from "@/lib/api-client";

/** Admin-only control. The server re-checks the role and the FAILED status; this is just UI. */
export function RetryButton({ orderId, size = "md" }: { orderId: string; size?: "sm" | "md" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        variant="danger"
        size={size}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await apiPost(`/api/admin/orders/${orderId}/retry`);
            if (!result.ok) setError(result.error.message);
            router.refresh();
          })
        }
      >
        {pending ? <Spinner /> : <span aria-hidden>↻</span>}
        {pending ? "Retrying…" : "Retry order"}
      </Button>
      {error ? (
        <span role="alert" className="max-w-56 text-right text-[12px] text-st-failed">
          {error}
        </span>
      ) : null}
    </span>
  );
}
