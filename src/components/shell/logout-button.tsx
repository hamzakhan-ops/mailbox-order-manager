"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { apiPost } from "@/lib/api-client";

export function LogoutButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await apiPost("/api/auth/logout");
          router.replace("/login");
          router.refresh();
        })
      }
      className="text-[13px] text-ink-faint underline-offset-4 transition-colors hover:text-signal hover:underline disabled:opacity-50"
    >
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}
